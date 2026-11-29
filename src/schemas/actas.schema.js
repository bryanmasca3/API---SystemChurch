import Joi from "joi";
import {
  idGen,
  stringStandard,
  textLong,
  dateGen,
  booleanGen,
  rangoFechas,
  paginacion,
  parcial,
} from "./common.schema.js";
import { MEDIDAS_DISCIPLINA, ESTADOS_DISCIPLINA } from "../models/actas.model.js";

/**
 * Las actas regularizan lo que ya está registrado: reciben el id de una persona existente
 * (registrada antes en /persona o /miembro). Nunca crean personas.
 */
const personaExistente = idGen.messages({
  "string.base": "Debe ser el id de una persona ya registrada: regístrala primero en Personas o Miembros",
});

const testigos = Joi.array().items(stringStandard).max(10);
const filtrosLibro = { ...rangoFechas, incluir_anuladas: booleanGen.default(false), ...paginacion };

export const anularActaSchema = Joi.object({ motivo: Joi.string().trim().min(5).max(500).required() });

// --- Bautismo (solo adultos) ---
const camposBautismoEditables = {
  lugar: stringStandard.optional().allow(""),
  oficiante: stringStandard,
  testigos,
  observacion: textLong.optional().allow(""),
};
// Solo miembros: la persona se registra antes como miembro (POST /miembro) y aquí se formaliza
export const createBautismoSchema = Joi.object({
  persona: idGen.required().messages({
    "string.base": "persona debe ser el id de un miembro ya registrado: regístralo primero con POST /miembro",
  }),
  fecha: dateGen.max("now").required(),
  ...camposBautismoEditables,
  oficiante: stringStandard.required(),
});
export const updateBautismoSchema = parcial(Joi.object(camposBautismoEditables));
export const listarBautismoSchema = Joi.object({ persona: idGen.optional(), ...filtrosLibro });

// --- Matrimonio ---
const registroCivil = Joi.object({
  municipalidad: stringStandard.optional().allow(""),
  numero_partida: stringStandard.max(40).optional().allow(""),
  fecha: dateGen.optional(),
});
const camposMatrimonioEditables = {
  lugar: stringStandard.optional().allow(""),
  oficiante: stringStandard,
  testigos,
  registro_civil: registroCivil,
  observacion: textLong.optional().allow(""),
};
export const createMatrimonioSchema = Joi.object({
  contrayente1: personaExistente.required(),
  contrayente2: personaExistente.required(),
  fecha: dateGen.max("now").required(),
  ...camposMatrimonioEditables,
  oficiante: stringStandard.required(),
});
export const updateMatrimonioSchema = parcial(Joi.object(camposMatrimonioEditables));
export const listarMatrimonioSchema = Joi.object({ persona: idGen.optional(), ...filtrosLibro });

// --- Dedicación de niños ---
const camposDedicacionEditables = {
  lugar: stringStandard.optional().allow(""),
  oficiante: stringStandard,
  testigos,
  observacion: textLong.optional().allow(""),
};
export const createDedicacionSchema = Joi.object({
  nino: personaExistente.required(),
  // Padre y/o madre (uno o dos)
  padres: Joi.array().items(personaExistente).min(1).max(2).required(),
  fecha: dateGen.max("now").required(),
  ...camposDedicacionEditables,
  oficiante: stringStandard.required(),
});
export const updateDedicacionSchema = parcial(Joi.object(camposDedicacionEditables));
export const listarDedicacionSchema = Joi.object({ persona: idGen.optional(), ...filtrosLibro });

// --- Disciplina (confidencial) ---
export const createDisciplinaSchema = Joi.object({
  miembro: idGen.required(),
  fecha: dateGen.max("now").required(),
  acta_consistorio: stringStandard.max(60).required(),
  medida: Joi.string().valid(...MEDIDAS_DISCIPLINA).required(),
  motivo: textLong.min(5).required(),
  fecha_revision: dateGen.optional(),
  observacion: textLong.optional().allow(""),
});
export const updateDisciplinaSchema = parcial(
  Joi.object({
    motivo: textLong.min(5),
    fecha_revision: dateGen.allow(null),
    observacion: textLong.allow(""),
  }),
);
export const restaurarDisciplinaSchema = Joi.object({
  fecha: dateGen.max("now").required(),
  acta_consistorio: stringStandard.max(60).required(),
  observacion: textLong.optional().allow(""),
});
export const listarDisciplinaSchema = Joi.object({
  miembro: idGen.optional(),
  estado: Joi.string().valid(...ESTADOS_DISCIPLINA).optional(),
  medida: Joi.string().valid(...MEDIDAS_DISCIPLINA).optional(),
  ...filtrosLibro,
});
