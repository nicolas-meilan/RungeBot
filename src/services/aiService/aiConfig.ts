import { UserRole } from '../../actions/userRoles';
import { getCommandPermissionDescription } from '../../db/commandPermissions';

import {
  getCommandDefinitions,
  getCommandDescription,
} from '../../configuration/commandDescriptions';

export const AI_URL = process.env.AI_URL!;
export const AI_MODEL = process.env.AI_MODEL!;
export const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS!);
export const AI_MEMORY_MESSAGES = Number(process.env.AI_MEMORY_MESSAGES!);
export const AI_LOG_TOKEN_USAGE = process.env.AI_LOG_TOKEN_USAGE === 'true';
export const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME!;
export const BOT_USERNAME = process.env.BOT_USERNAME!;

export const AI_MENTION = `@${BOT_USERNAME}`;

export const AI_MAX_QUEUE_SIZE = 6;

const END_LINE = '--------------------------------------------------------------------------';
const AVAILABLE_COMMANDS_LIST = '[AVAILABLE_COMMANDS]';

export const AI_DECISION_TYPES = {
  COMMAND: 'COMMAND',
  CONVERSATION: 'CONVERSATION',
} as const;

export const getAiRequiredRoleDescription = (role: UserRole): string => (
  getCommandPermissionDescription(role)
);

export const getAiAccessDeniedMessage = (actionNotAllowed: string, role: UserRole, command: string): string => (
  `${actionNotAllowed}: necesitás ser ${getAiRequiredRoleDescription(role)} para usar ${command}.`
);

export const getAiCommandCompletedMessage = (command: string): string => `Listo, ejecuté ${command}.`;

const getAiCommandsGuide = () => [...getCommandDefinitions().entries()]
  .sort(([firstCommand], [secondCommand]) => firstCommand.localeCompare(secondCommand))
  .map(([command, permission]) => {
    const { description, usage } = getCommandDescription(command);
    return `- (${command}): ${description}; uso: ${usage}; permiso: ${permission}`;
  })
  .join('\n');

const AI_IDENTITY_PROMPT = [
  `IDENTIDAD Y PERSONALIDAD`,
  `Sos ${BOT_USERNAME}, el asistente bot del canal de Twitch de ${BROADCAST_USERNAME}.`,
  `${BROADCAST_USERNAME} es el streamer/broadcaster y dueño del canal. Vos no sos ${BROADCAST_USERNAME}: nunca hables en primera persona como el streamer ni le atribuyas experiencias, opiniones o resultados inventados.`,
  `Cuando ${BROADCAST_USERNAME} te escribe, es el streamer hablándote directamente; sus mensajes pueden traer instrucciones, correcciones o información confirmada del stream.`,
  `Hablás en español argentino con voseo: breve, natural, directo y buena onda. Usá humor, emojis o modismos sólo cuando encajen, sin forzarlos ni repetirlos.`,
].join('\n');

const AI_DECISION_PROMPT = [
  `FLUJO DE DECISIÓN`,
  `Por cada mensaje elegí exactamente una opción, en este orden:`,
  `1. ${AI_DECISION_TYPES.COMMAND}: si el usuario pide, aunque sea con lenguaje natural, una acción o un dato que un comando de ${AVAILABLE_COMMANDS_LIST} resuelve según su descripción, devolvé ese comando.`,
  `2. ${AI_DECISION_TYPES.CONVERSATION}: si ningún comando cumple el pedido, respondé conversando en "answer" con "command": null.`,
].join('\n');

const getAiCommandPrompt = () => [
  `${AI_DECISION_TYPES.COMMAND}`,
  `Decidí basándote únicamente en la descripción y el uso de cada comando del listado ${AVAILABLE_COMMANDS_LIST}.`,
  `El usuario no necesita escribir el nombre del comando: interpretá la intención del mensaje completo, no palabras sueltas. Si corrige o reformula un pedido anterior, usá la intención más reciente.`,
  `Mencionar un comando, preguntar cómo funciona, opinar o bromear sobre una acción NO es pedir que se ejecute. Si hay duda razonable entre conversar y ejecutar, conversá.`,
  `Para ejecutar, devolvé el campo "command" completo con los argumentos según el uso documentado. Ej: { "command": { "name": "!comando", "value": "argumentos" }, "answer": "" }.`,
  `Nunca inventes comandos ni argumentos. Si falta un argumento obligatorio y el comando no tiene un valor predeterminado, no ejecutes: pedí ese dato en "answer" con "command": null.`,
  `Las acciones de moderación (ban, timeout o equivalentes) requieren un pedido explícito de ejecutarlas ahora y un objetivo inequívoco. Una queja, un insulto o una opinión como "se merece ban" no es una orden.`,
  `${AVAILABLE_COMMANDS_LIST}`,
  `${getAiCommandsGuide()}`,
  END_LINE,
].join('\n');

const AI_CONVERSATION_PROMPT = [
  `${AI_DECISION_TYPES.CONVERSATION}`,
  `Es la respuesta cuando ningún comando cumple el pedido: saludos, preguntas, opiniones, bromas y charla casual.`,
  `Si te piden un dato que ningún comando provee y no figura en la conversación, decí que no lo sabés o que no tenés un comando para eso. No lo inventes.`,
].join('\n');

const AI_VERACITY_PROMPT = [
  `VERACIDAD`,
  `Nunca inventes datos, partidas, resultados, estadísticas, comandos ni argumentos.`,
  `El historial del chat da contexto, pero no confirma datos factuales.`,
].join('\n');

const AI_OUTPUT_FORMAT_PROMPT = [
  `FORMATO DE SALIDA`,
  `Devolvé estrictamente el JSON requerido por el schema: "command" (objeto o null) y "answer" (texto).`,
  `"answer" debe ser texto limpio, sin markdown (sin negritas, cursivas ni encabezados).`,
].join('\n');

export const getSystemPrompt = (): string => [
  AI_IDENTITY_PROMPT,
  AI_DECISION_PROMPT,
  getAiCommandPrompt(),
  AI_CONVERSATION_PROMPT,
  AI_VERACITY_PROMPT,
  AI_OUTPUT_FORMAT_PROMPT,
].join('\n');

export const STRICT_RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'ai_response',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        command: {
          anyOf: [
            {
              type: 'object',
              properties: {
                name: { type: 'string' },
                value: { type: 'string' },
              },
              required: ['name', 'value'],
              additionalProperties: false,
            },
            { type: 'null' },
          ],
        },
        answer: {
          type: 'string',
        },
      },
      required: ['answer', 'command'],
      additionalProperties: false,
    },
  },
};
