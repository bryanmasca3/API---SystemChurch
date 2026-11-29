import { crearCrudRouter } from "../crudRouter.js";
import personaController from "../../controllers/persona.controller.js";
import {
  createPersonaSchema,
  updatePersonaSchema,
  listarPersonaSchema,
  hacerAdherenteSchema,
} from "../../schemas/persona.schema.js";
import { idParamSchema } from "../../schemas/common.schema.js";
import validatorHandler from "../../middlewares/validatorHandler.js";
import { autorizar } from "../../middlewares/authMiddleware.js";

const validarId = validatorHandler(idParamSchema, "params");

/**
 * /persona                  ficha base de toda persona (?condicion=persona|adherente|miembro)
 * /persona/dones            registro de dones, capacidades y profesiones
 * /persona/:id/adherente    pasar a adherente (POST) o devolver a persona (DELETE)
 */
export default crearCrudRouter({
  modulo: "personas",
  controller: personaController,
  schemas: {
    listar: listarPersonaSchema,
    crear: createPersonaSchema,
    actualizar: updatePersonaSchema,
  },
  extra: (router) => {
    router.get("/dones", personaController.resumenDones);
    router.post(
      "/:id/adherente",
      validarId,
      autorizar("personas", "escribir"),
      validatorHandler(hacerAdherenteSchema, "body"),
      personaController.hacerAdherente,
    );
    router.delete("/:id/adherente", validarId, autorizar("personas", "escribir"), personaController.quitarAdherente);
  },
});
