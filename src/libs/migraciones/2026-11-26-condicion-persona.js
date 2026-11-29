/**
 * Migración 2026-11-26: condición de cada persona (persona / adherente / miembro).
 *
 *   npm run migrar:condicion              -> SIMULACIÓN
 *   npm run migrar:condicion -- --aplicar -> escribe
 *
 * - Toda persona con registro de miembro       -> "miembro".
 * - Toda persona enlazada a un adherente antiguo (colección per_aderents) -> "adherente",
 *   con su fecha, quién la invitó y la observación.
 * - El resto                                    -> "persona".
 * Los adherentes antiguos sin persona no se pueden migrar: se listan para revisarlos a mano.
 * Idempotente: solo cambia las personas cuya condición no coincide.
 */
import mongoose from "mongoose";
import config from "../../config/env.config.js";
import { MODELOS } from "../../models/nombres.js";
import { PersonaModel } from "../../models/persona.model.js";
import { MiembroModel } from "../../models/miembro.model.js";

const APLICAR = process.argv.includes("--aplicar");

await mongoose.connect(config.MONGO_URI, { autoIndex: false });
console.log(`BD: ${mongoose.connection.name} | modo: ${APLICAR ? "APLICAR" : "SIMULACIÓN (usa --aplicar para escribir)"}\n`);

const adherentesAntiguos = mongoose.connection.collection(mongoose.pluralize()(MODELOS.ADHERENTE));
const [personas, miembros, antiguos] = await Promise.all([
  PersonaModel.find({}, { condicion: 1, adhesion: 1 }).lean(),
  MiembroModel.distinct("person"),
  adherentesAntiguos.find().toArray(),
]);
const esMiembro = new Set(miembros.map(String));
const adhesionDe = new Map(antiguos.filter((a) => a.person).map((a) => [String(a.person), a]));
const sinPersona = antiguos.filter((a) => !a.person);

const cambios = { miembro: 0, adherente: 0, persona: 0 };
const operaciones = [];
for (const p of personas) {
  const id = String(p._id);
  const antiguo = adhesionDe.get(id);
  const condicion = esMiembro.has(id) ? "miembro" : antiguo ? "adherente" : "persona";
  const $set = {};
  if (p.condicion !== condicion) $set.condicion = condicion;
  if (antiguo && !p.adhesion?.fecha) {
    $set.adhesion = {
      fecha: antiguo.createdAt ?? antiguo._id.getTimestamp(),
      invitado_por: antiguo.relation,
      observacion: [antiguo.code && `Código anterior: ${antiguo.code}`, antiguo.observacion ?? antiguo["observación"]]
        .filter(Boolean)
        .join(" · ") || undefined,
    };
  }
  if (Object.keys($set).length) {
    cambios[condicion] += 1;
    operaciones.push({ updateOne: { filter: { _id: p._id }, update: { $set } } });
  }
}

console.log(`Personas: ${personas.length} | miembros: ${esMiembro.size} | adherentes antiguos: ${antiguos.length}`);
console.log(`A actualizar → miembro: ${cambios.miembro}, adherente: ${cambios.adherente}, persona: ${cambios.persona}`);
if (sinPersona.length) {
  console.log(
    `\nRevisar a mano (adherentes antiguos SIN persona, no se migran): ${sinPersona.map((a) => a.code ?? a._id).join(", ")}`,
  );
}
if (APLICAR && operaciones.length) {
  await PersonaModel.createIndexes();
  await PersonaModel.bulkWrite(operaciones);
}

await mongoose.disconnect();
console.log(APLICAR ? `\n${operaciones.length} persona(s) actualizadas.` : "\nSimulación: no se escribió nada.");
