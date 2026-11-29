import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor, sembrarBasico } from "./helpers/servidor.js";

describe("Personas, miembros, adherentes y ubigeo", () => {
  let api, datos, t;
  before(async () => {
    api = await iniciarServidor();
    datos = await sembrarBasico(api);
    t = api.tokenAdmin;
  });
  after(() => api.cerrar());

  it("crea un miembro a partir de una persona registrada y la devuelve poblada", async () => {
    const m = await api.crearMiembro(
      { name: "Rosa", surname: "Quispe", doi: "04512345", phone: "+51 963 211 646" },
      { state: datos.estado._id, placeconvert: "Arequipa" },
      t,
    );
    assert.equal(m.person.name, "Rosa");
    assert.equal(m.person.doi, "04512345"); // conserva el cero
    assert.equal(m.person.phone, "+51 963 211 646");
    assert.equal(m.state.description, "Activo");
  });

  it("el miembro solo se crea con una persona ya registrada", async () => {
    const antes = (await api.esperar(200, "GET", "/persona", null, t)).meta.total;
    await api.esperar(400, "POST", "/miembro", { state: datos.estado._id, person: { name: "X", surname: "Y" } }, t);
    await api.esperar(400, "POST", "/miembro", { state: datos.estado._id, person: "507f1f77bcf86cd799439011" }, t);
    const despues = (await api.esperar(200, "GET", "/persona", null, t)).meta.total;
    assert.equal(despues, antes);
    // Si falla el miembro, la persona conserva su condición
    const p = await api.esperar(201, "POST", "/persona", { name: "Falla", surname: "Estado" }, t);
    await api.esperar(400, "POST", "/miembro", { state: "507f1f77bcf86cd799439011", person: p._id }, t);
    assert.equal((await api.esperar(200, "GET", `/persona/${p._id}`, null, t)).condicion, "persona");
  });

  it("una persona solo puede ser miembro una vez y el DOI es único", async () => {
    await api.esperar(409, "POST", "/miembro", { state: datos.estado._id, person: datos.miembro.person._id }, t);
    await api.esperar(201, "POST", "/persona", { name: "A", surname: "B", doi: "72117609" }, t);
    await api.esperar(409, "POST", "/persona", { name: "C", surname: "D", doi: "72117609" }, t);
    await api.esperar(400, "POST", "/persona", { name: "C", surname: "D", doi: "12-34" }, t);
  });

  it("protege registros en uso", async () => {
    await api.esperar(409, "DELETE", `/catalogo/estado/${datos.estado._id}`, null, t);
    await api.esperar(409, "DELETE", `/persona/${datos.miembro.person._id}`, null, t);
    await api.esperar(409, "POST", "/catalogo/estado", { description: "Activo" }, t);
  });

  it("pagina y busca sin distinguir tildes", async () => {
    for (let i = 0; i < 25; i++) await api.esperar(201, "POST", "/persona", { name: `P${i}`, surname: "Lote" }, t);
    const p1 = await api.esperar(200, "GET", "/persona?limite=10", null, t);
    assert.equal(p1.data.length, 10);
    assert.equal(p1.meta.paginas, Math.ceil(p1.meta.total / 10));
    const busq = await api.esperar(200, "GET", "/persona?buscar=perez", null, t);
    assert.equal(busq.meta.total, 1); // "Pérez"
    await api.esperar(400, "GET", "/persona?limite=500", null, t);
    const cats = await api.esperar(200, "GET", "/catalogo/estado", null, t);
    assert.ok(Array.isArray(cats), "los catálogos no se paginan");
  });

  it("actualización parcial: exige al menos un campo", async () => {
    await api.esperar(400, "PUT", `/miembro/${datos.miembro._id}`, {}, t);
    const m = await api.esperar(200, "PUT", `/miembro/${datos.miembro._id}`, { testimony: "Testimonio" }, t);
    assert.equal(m.testimony, "Testimonio");
  });

  it("valida la jerarquía del ubigeo", async () => {
    const UD = api.mongoose.model("util_departament");
    const UP = api.mongoose.model("util_province");
    const UDi = api.mongoose.model("util_district");
    const u = (id, nombre, padre) => ({ id_ubigeo: id, nombre_ubigeo: nombre, codigo_ubigeo: id, etiqueta_ubigeo: nombre, buscador_ubigeo: nombre, numero_hijos_ubigeo: "1", nivel_ubigeo: "1", id_padre_ubigeo: padre });
    const aqp = await UD.create(u("04", "Arequipa", "00"));
    const lima = await UD.create(u("15", "Lima", "00"));
    const prov = await UP.create(u("0401", "Arequipa", "04"));
    const cayma = await UDi.create(u("040103", "Cayma", "0401"));

    const p = datos.miembro.person._id;
    await api.esperar(200, "PUT", `/persona/${p}`, { departament: aqp._id, province: prov._id, district: cayma._id }, t);
    const r = await api.req("PUT", `/persona/${p}`, { departament: lima._id }, t);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /no pertenece al departamento Lima/);
    const provs = await api.esperar(200, "GET", "/ubigeo/provincia?padre=04", null, t);
    assert.equal(provs.length, 1);
    await api.esperar(400, "GET", "/ubigeo/planeta", null, t);
  });

  describe("Condición: persona → adherente → miembro", () => {
    const condicionDe = async (id) => (await api.esperar(200, "GET", `/persona/${id}`, null, t)).condicion;

    it("toda persona nueva empieza como 'persona' y la condición no se edita a mano", async () => {
      const p = await api.esperar(201, "POST", "/persona", { name: "Nueva", surname: "Ficha" }, t);
      assert.equal(p.condicion, "persona");
      const r = await api.req("PUT", `/persona/${p._id}`, { condicion: "miembro" }, t);
      assert.equal(r.status, 400);
      assert.match(r.body.message, /adherente/);
      // Al crearla tampoco se acepta la condición
      const conCondicion = await api.esperar(201, "POST", "/persona", { name: "X", surname: "Y", condicion: "miembro" }, t);
      assert.equal(conCondicion.condicion, "persona");
    });

    it("pasar a adherente es una decisión manual, con quién lo invitó", async () => {
      const p = await api.esperar(201, "POST", "/persona", { name: "Carlos", surname: "Adherente" }, t);
      const a = await api.esperar(200, "POST", `/persona/${p._id}/adherente`, { fecha: "2025-03-01", invitado_por: datos.miembro._id, observacion: "Asiste cada domingo" }, t);
      assert.equal(a.condicion, "adherente");
      // Se devuelve poblado: el miembro que lo invitó, con su nombre
      assert.equal(String(a.adhesion.invitado_por._id), String(datos.miembro._id));
      assert.equal(a.adhesion.invitado_por.person.name, "Juan");
      await api.esperar(409, "POST", `/persona/${p._id}/adherente`, { fecha: "2025-03-01" }, t);
      await api.esperar(400, "POST", `/persona/${p._id}/adherente`, {}, t); // falta la fecha
      const lista = await api.esperar(200, "GET", "/persona?condicion=adherente", null, t);
      assert.ok(lista.data.every((x) => x.condicion === "adherente"));
      assert.ok(lista.data.some((x) => String(x._id) === String(p._id)));
      // El miembro que lo invitó no se puede eliminar
      await api.esperar(409, "DELETE", `/miembro/${datos.miembro._id}`, null, t);
    });

    it("al hacerse miembro deja de ser adherente (nunca ambas cosas)", async () => {
      const p = await api.esperar(201, "POST", "/persona", { name: "Luisa", surname: "Camino" }, t);
      await api.esperar(200, "POST", `/persona/${p._id}/adherente`, { fecha: "2025-01-10" }, t);
      const m = await api.esperar(201, "POST", "/miembro", { state: datos.estado._id, person: p._id }, t);
      assert.equal(m.person.condicion, "miembro");
      assert.equal(await condicionDe(p._id), "miembro");
      await api.esperar(409, "POST", `/persona/${p._id}/adherente`, { fecha: "2025-02-01" }, t);
      await api.esperar(409, "DELETE", `/persona/${p._id}/adherente`, null, t);

      // Si se elimina el registro de miembro, vuelve a adherente (lo fue antes)
      await api.esperar(204, "DELETE", `/miembro/${m._id}`, null, t);
      assert.equal(await condicionDe(p._id), "adherente");
      // ...y se puede devolver a persona
      const vuelta = await api.esperar(200, "DELETE", `/persona/${p._id}/adherente`, null, t);
      assert.equal(vuelta.condicion, "persona");
    });

    it("al registrarse como miembro queda 'miembro' y el bautismo lo mantiene", async () => {
      const m = await api.crearMiembro({ name: "Directo", surname: "Miembro" }, { state: datos.estado._id }, t);
      assert.equal(m.person.condicion, "miembro");
      await api.esperar(201, "POST", "/actas/bautismo", { persona: m.person._id, fecha: "2025-04-01", oficiante: "Pastor" }, t);
      assert.equal(await condicionDe(m.person._id), "miembro");
    });
  });
});
