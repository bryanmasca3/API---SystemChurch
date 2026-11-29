import Boom from "@hapi/boom";
import BaseService from "./base.service.js";
import { OficialModel, OFICIOS } from "../models/oficial.model.js";
import { MiembroModel } from "../models/miembro.model.js";
import { DepartamentoModel } from "../models/departamento.model.js";
import { MiembroDepartamentoModel } from "../models/miembroDepartamento.model.js";

const POPULATE = [
  {
    path: "miembro",
    select: "person state",
    populate: [{ path: "person", select: "name surname phone" }, { path: "state", select: "description" }],
  },
];
const ORDEN_OFICIO = Object.fromEntries(OFICIOS.map((o, i) => [o, i]));
// Orden de los cargos en una directiva (los demás van después, por nombre)
const CARGOS = ["PRESIDENTE", "MODERADOR", "VICEPRESIDENTE", "SECRETARIO", "TESORERO"];
const rangoCargo = (cargo = "") => {
  const i = CARGOS.findIndex((c) => String(cargo).toUpperCase().startsWith(c));
  return i === -1 ? CARGOS.length : i;
};

class OficialService extends BaseService {
  constructor() {
    super(OficialModel, {
      nombre: "Oficial",
      orden: { estado: 1, oficio: 1, fecha_inicio: -1 },
      populate: POPULATE,
      referencias: [{ campo: "miembro", model: MiembroModel, nombre: "miembro" }],
    });
  }

  construirFiltro({ oficio, estado, condicion, miembro } = {}) {
    return {
      ...(oficio && { oficio }),
      ...(estado && { estado }),
      ...(condicion && { condicion }),
      ...(miembro && { miembro }),
    };
  }

  /** Solo un miembro ACTIVO puede iniciar un periodo como oficial. */
  async validarMiembroActivo(miembroId) {
    const miembro = await MiembroModel.findById(miembroId).populate("state", "description").lean();
    if (!miembro) throw Boom.badRequest("No existe: miembro");
    if (miembro.state?.description?.toUpperCase() !== "ACTIVO") {
      throw Boom.conflict(`Solo un miembro activo puede ser oficial (estado actual: ${miembro.state?.description ?? "sin estado"})`);
    }
  }

  async crear(data) {
    await this.validarMiembroActivo(data.miembro);
    if (await OficialModel.exists({ miembro: data.miembro, oficio: data.oficio, estado: "activo" })) {
      throw Boom.conflict(`El miembro ya tiene un periodo activo como ${data.oficio}`);
    }
    return super.crear(data);
  }

  async actualizar(id, data) {
    const actual = await OficialModel.findById(id).lean();
    if (!actual) throw this.noEncontrado();
    const oficio = data.oficio ?? actual.oficio;
    const condicion = "condicion" in data ? data.condicion : actual.condicion;
    if (oficio === "anciano" && !condicion) throw Boom.badRequest("Un anciano debe ser ordenado o a prueba");
    if (oficio !== "anciano" && condicion) throw Boom.badRequest("La condición solo aplica a ancianos");
    const estado = data.estado ?? actual.estado;
    const fechaFin = "fecha_fin" in data ? data.fecha_fin : actual.fecha_fin;
    if (estado !== "activo" && !fechaFin) {
      throw Boom.badRequest("Indica la fecha_fin al terminar el periodo");
    }
    if (fechaFin && new Date(fechaFin) < new Date(data.fecha_inicio ?? actual.fecha_inicio)) {
      throw Boom.badRequest("La fecha_fin no puede ser anterior a la fecha_inicio");
    }
    // Pasar de "a prueba" a "ordenado" exige la fecha de ordenación
    if (condicion === "ordenado" && actual.condicion === "a_prueba" && !(data.fecha_ordenacion ?? actual.fecha_ordenacion)) {
      throw Boom.badRequest("Indica la fecha_ordenacion al ordenar al anciano");
    }
    return super.actualizar(id, data);
  }

  /**
   * Composición eclesial: el consistorio (integrantes del departamento marcado como consistorio,
   * con su cargo), los oficiales en funciones, los oficios de cada miembro (puede tener varios)
   * y la directiva de cada departamento.
   */
  async composicion() {
    const [activos, departamentos, integrantes] = await Promise.all([
      this.buscar({ estado: "activo" }),
      DepartamentoModel.find({}, { description: 1, es_consistorio: 1 }).sort({ description: 1 }).lean(),
      MiembroDepartamentoModel.find()
        .populate({ path: "member", select: "person", populate: { path: "person", select: "name surname" } })
        .populate("role", "description")
        .lean(),
    ]);

    const nombre = (m) => (m?.person ? `${m.person.surname}, ${m.person.name}` : "(sin persona)");
    const porOficio = (a, b) => ORDEN_OFICIO[a] - ORDEN_OFICIO[b];
    // Oficios en funciones de cada miembro
    const oficiosDe = new Map();
    for (const o of activos) {
      const k = String(o.miembro?._id);
      oficiosDe.set(k, [...(oficiosDe.get(k) ?? []), o.oficio].sort(porOficio));
    }
    const fila = (i) => ({
      miembro: i.member?._id ?? null,
      nombre: nombre(i.member),
      cargo: i.role?.description ?? null,
      oficios: oficiosDe.get(String(i.member?._id)) ?? [],
    });
    const ordenFila = (a, b) => rangoCargo(a.cargo) - rangoCargo(b.cargo) || a.nombre.localeCompare(b.nombre, "es");
    const deDepartamento = (d) => integrantes.filter((i) => String(i.departament) === String(d._id)).map(fila).sort(ordenFila);

    // El consistorio se renueva a mano, como cualquier departamento (el requisito se valida al agregar)
    const depConsistorio = departamentos.find((d) => d.es_consistorio) ?? null;
    const consistorio = depConsistorio ? deDepartamento(depConsistorio) : [];

    const oficiales = activos
      .map((o) => ({
        miembro: o.miembro?._id ?? null,
        nombre: nombre(o.miembro),
        oficio: o.oficio,
        condicion: o.condicion ?? null,
        fecha_ordenacion: o.fecha_ordenacion ?? null,
        fecha_inicio: o.fecha_inicio,
        fecha_fin: o.fecha_fin ?? null,
      }))
      .sort((a, b) => porOficio(a.oficio, b.oficio) || a.nombre.localeCompare(b.nombre, "es"));

    // Cada miembro con oficio, una sola vez, con todos sus oficios y los departamentos donde sirve
    const cargosDe = new Map();
    for (const d of departamentos) {
      for (const f of deDepartamento(d)) {
        const k = String(f.miembro);
        cargosDe.set(k, [...(cargosDe.get(k) ?? []), f.cargo ? `${d.description} (${f.cargo})` : d.description]);
      }
    }
    const vistos = new Set();
    const porMiembro = [];
    for (const o of oficiales) {
      const k = String(o.miembro);
      if (vistos.has(k)) continue;
      vistos.add(k);
      porMiembro.push({ miembro: o.miembro, nombre: o.nombre, oficios: oficiosDe.get(k) ?? [], departamentos: cargosDe.get(k) ?? [] });
    }
    porMiembro.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

    return {
      fecha: new Date(),
      consistorio: {
        departamento: depConsistorio?.description ?? null,
        integrantes: consistorio,
      },
      oficiales,
      por_miembro: porMiembro,
      departamentos: departamentos
        .filter((d) => !d.es_consistorio)
        .map((d) => ({ _id: d._id, departamento: d.description, integrantes: deDepartamento(d) })),
    };
  }
}

export default OficialService;
