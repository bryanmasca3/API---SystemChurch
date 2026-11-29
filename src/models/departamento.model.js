import mongoose from "mongoose";
import { MODELOS } from "./nombres.js";

const { Schema, model } = mongoose;

// Departamento / grupo de la iglesia (Consistorio, Liga Femenina, Escuela Dominical...)
const departamentoSchema = new Schema({
  description: { type: String, required: true, unique: true, trim: true },
  // El consistorio es un departamento más: sus integrantes se agregan y renuevan a mano, y al
  // agregarlos deben ser pastor o anciano. Solo un departamento puede estar marcado.
  es_consistorio: { type: Boolean, default: false },
});

departamentoSchema.index({ es_consistorio: 1 }, { unique: true, partialFilterExpression: { es_consistorio: true } });

export const DepartamentoModel = model(MODELOS.DEPARTAMENTO, departamentoSchema);
