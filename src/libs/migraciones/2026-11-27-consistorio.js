/**
 * Migración 2026-11-27: el consistorio pasa a ser un departamento con integrantes explícitos.
 *
 *   npm run migrar:consistorio              -> SIMULACIÓN
 *   npm run migrar:consistorio -- --aplicar -> escribe
 *
 * - Marca como consistorio (es_consistorio) el departamento llamado "CONSISTORIO" (si ninguno lo está).
 * - Los pastores y ancianos activos que tenían integra_consistorio pasan a ser integrantes de ese
 *   departamento (cargo VOCAL; se ajusta luego a mano). Los diáconos marcados se listan para revisarlos.
 * - Quita el campo integra_consistorio de todos los oficiales.
 * Idempotente.
 */
import mongoose from "mongoose";
import config from "../../config/env.config.js";
import { DepartamentoModel } from "../../models/departamento.model.js";
import { MiembroDepartamentoModel } from "../../models/miembroDepartamento.model.js";
import { RolMiembroModel } from "../../models/catalogo.model.js";
import { OficialModel, OFICIOS_CONSISTORIO } from "../../models/oficial.model.js";

const APLICAR = process.argv.includes("--aplicar");

await mongoose.connect(config.MONGO_URI, { autoIndex: false });
console.log(`BD: ${mongoose.connection.name} | modo: ${APLICAR ? "APLICAR" : "SIMULACIÓN (usa --aplicar para escribir)"}\n`);

// El campo ya no está en el esquema: se lee y se quita con la colección directamente
const oficiales = mongoose.connection.collection(OficialModel.collection.name);

let dep = await DepartamentoModel.findOne({ es_consistorio: true }).lean();
if (!dep) {
  dep = await DepartamentoModel.findOne({ description: /^\s*consistorio\s*$/i }).lean();
  if (dep) {
    console.log(`Departamento consistorio: "${dep.description}" (se marcará es_consistorio)`);
    if (APLICAR) await DepartamentoModel.updateOne({ _id: dep._id }, { es_consistorio: true });
  } else {
    console.log('No hay un departamento "CONSISTORIO": créalo y márcalo como consistorio desde Departamentos.');
  }
} else {
  console.log(`Departamento consistorio: "${dep.description}" (ya marcado)`);
}

const marcados = await oficiales.find({ integra_consistorio: true, estado: "activo" }).toArray();
const aMover = marcados.filter((o) => OFICIOS_CONSISTORIO.includes(o.oficio));
const revisar = marcados.filter((o) => !OFICIOS_CONSISTORIO.includes(o.oficio));

let agregados = 0;
if (dep && aMover.length) {
  let vocal = await RolMiembroModel.findOne({ description: /^vocal$/i }).lean();
  if (!vocal && APLICAR) vocal = (await RolMiembroModel.create({ description: "VOCAL" })).toObject();
  for (const miembro of new Set(aMover.map((o) => String(o.miembro)))) {
    if (await MiembroDepartamentoModel.exists({ departament: dep._id, member: miembro })) continue;
    agregados += 1;
    if (APLICAR) await MiembroDepartamentoModel.create({ departament: dep._id, member: miembro, role: vocal._id });
  }
}
console.log(`Pastores y ancianos marcados: ${aMover.length} | a agregar como integrantes: ${agregados}`);
if (revisar.length) {
  console.log(`Revisar a mano (marcados pero no son pastor ni anciano; no se agregan): ${revisar.map((o) => `${o.oficio} ${o.miembro}`).join(", ")}`);
}

const conCampo = await oficiales.countDocuments({ integra_consistorio: { $exists: true } });
console.log(`Oficiales con el campo integra_consistorio a quitar: ${conCampo}`);
if (APLICAR) {
  await oficiales.updateMany({ integra_consistorio: { $exists: true } }, { $unset: { integra_consistorio: "" } });
  await DepartamentoModel.syncIndexes();
}

await mongoose.disconnect();
console.log(APLICAR ? "\nMigración aplicada." : "\nSimulación: no se escribió nada.");
