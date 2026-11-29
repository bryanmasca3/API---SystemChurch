import Boom from "@hapi/boom";
import BaseService from "./base.service.js";
import { sincronizarCondicion } from "./persona.service.js";
import { MiembroModel } from "../models/miembro.model.js";
import { PersonaModel } from "../models/persona.model.js";
import { EstadoModel } from "../models/catalogo.model.js";
import { RolLimpiezaModel } from "../models/rolLimpieza.model.js";
import { ReunionMiembroModel } from "../models/reunionMiembro.model.js";
import { MiembroDepartamentoModel } from "../models/miembroDepartamento.model.js";
import { AsistenciaSantaCenaModel } from "../models/asistenciaSantaCena.model.js";
import { UsuarioModel } from "../models/usuario.model.js";
import { BienModel } from "../models/bien.model.js";
import { MovimientoFinancieroModel } from "../models/movimientoFinanciero.model.js";
import { EventoMembresiaModel, ESTADO_POR_EVENTO } from "../models/eventoMembresia.model.js";
import { ActaBautismoModel, ActaDisciplinaModel } from "../models/actas.model.js";
import { OficialModel } from "../models/oficial.model.js";
import { VisitaModel, CasoDiaconiaModel } from "../models/pastoral.model.js";
import { SesionServicioModel } from "../models/sesionServicio.model.js";
import { EventoModel } from "../models/evento.model.js";
import { registrarEvento, estadoPorNombre } from "./membresia.service.js";

class MiembroService extends BaseService {
  constructor() {
    super(MiembroModel, {
      nombre: "Miembro",
      orden: { createdAt: -1 },
      paginado: true,
      populate: ["person", "state"],
      referencias: [
        { campo: "state", model: EstadoModel, nombre: "estado" },
        { campo: "person", model: PersonaModel, nombre: "persona" },
      ],
      dependencias: [
        { model: RolLimpiezaModel, campo: "membermain", nombre: "el rol de limpieza" },
        { model: ReunionMiembroModel, campo: "member", nombre: "asistencias a reuniones" },
        { model: MiembroDepartamentoModel, campo: "member", nombre: "un departamento" },
        { model: AsistenciaSantaCenaModel, campo: "miembro", nombre: "asistencias a Santa Cena" },
        { model: PersonaModel, campo: "adhesion.invitado_por", nombre: "adherentes que invitó" },
        { model: UsuarioModel, campo: "miembro", nombre: "una cuenta de usuario" },
        { model: BienModel, campo: "encargado", nombre: "bienes del inventario a su cargo" },
        { model: MovimientoFinancieroModel, campo: "miembro", nombre: "diezmos registrados" },
        { model: ActaBautismoModel, campo: "miembro", nombre: "un acta de bautismo" },
        { model: ActaDisciplinaModel, campo: "miembro", nombre: "actas de disciplina" },
        { model: OficialModel, campo: "miembro", nombre: "periodos como oficial de la iglesia" },
        { model: VisitaModel, campo: "visitantes", nombre: "visitas pastorales (como visitante)" },
        { model: CasoDiaconiaModel, campo: "responsable", nombre: "casos de diaconía a su cargo" },
        { model: SesionServicioModel, campo: "programa.director.miembro", nombre: "programas de culto (director)" },
        { model: SesionServicioModel, campo: "programa.predicador.miembro", nombre: "programas de culto (predicador)" },
        { model: SesionServicioModel, campo: "programa.lectura_biblica.miembro", nombre: "programas de culto (lectura bíblica)" },
        { model: EventoModel, campo: "responsable", nombre: "eventos a su cargo" },
      ],
    });
  }

  /**
   * Crea un miembro a partir de una persona ya registrada (persona o adherente).
   * `ingreso` (opcional) registra cómo llegó (traslado recibido, reafirmación de fe) y define
   * su estado; sin `ingreso` se usa `state` y queda un evento "registro" en el historial.
   * Si ingresa por bautismo, después se registra su acta (POST /actas/bautismo).
   * Si algo falla, se revierte lo creado.
   */
  async crear({ person, ingreso, ...datosMiembro }, usuarioId) {
    if (ingreso) {
      datosMiembro.state = (await estadoPorNombre(ESTADO_POR_EVENTO[ingreso.tipo]))._id;
    }
    if (await MiembroModel.exists({ person })) {
      throw Boom.conflict("Esa persona ya está registrada como miembro");
    }

    let miembro;
    try {
      miembro = await super.crear({ ...datosMiembro, person });
      await registrarEvento(
        ingreso
          ? { ...ingreso, miembro: miembro._id }
          : { miembro: miembro._id, tipo: "registro", fecha: new Date(), observacion: "Alta en el sistema" },
        { usuarioId },
      );
      // La persona pasa a condición "miembro" (deja de ser adherente)
      await sincronizarCondicion(person, true);
      return this.obtener(miembro._id);
    } catch (error) {
      if (miembro) {
        await MiembroModel.findByIdAndDelete(miembro._id);
        await EventoMembresiaModel.deleteMany({ miembro: miembro._id });
        await sincronizarCondicion(person, false);
      }
      throw error;
    }
  }

  /**
   * Al eliminar un miembro (sin actas ni otros vínculos) se borra también su historial y la
   * persona vuelve a adherente (si alguna vez lo fue) o a persona.
   */
  async eliminar(id) {
    const doc = await super.eliminar(id);
    await EventoMembresiaModel.deleteMany({ miembro: id });
    await sincronizarCondicion(doc.person, false);
    return doc;
  }
}

export default MiembroService;
