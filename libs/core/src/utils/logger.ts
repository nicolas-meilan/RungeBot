import winston from 'winston';
import { redactLogText } from './logSecrets';

const { combine, timestamp, printf } = winston.format;

const LEVEL = Symbol.for('level');

/**
 * What a line may carry. An error of an HTTP request has the whole request inside, with its tokens: of anything
 * logged only the message, the stack, and these labels stay, and the texts lose every secret.
 */
const safeLine = winston.format((info) => {
  const line: winston.Logform.TransformableInfo = {
    [LEVEL]: info[LEVEL],
    level: info.level,
    message: redactLogText(String(info.message)),
  };
  if (typeof info.stack === 'string') line.stack = redactLogText(info.stack);
  if (typeof info.code === 'string' || typeof info.code === 'number') line.code = info.code;
  if (typeof info.status === 'number') line.status = info.status;
  return line;
});

const logFormat = printf(({ level, message, timestamp }) => {
  return `${timestamp} [${level}]: ${message}`;
});

const logger = winston.createLogger({
  level: 'info',
  format: combine(
    safeLine(),
    timestamp(),
    logFormat,
  ),
  transports: [
    new winston.transports.Console({ format: winston.format.combine(winston.format.colorize(), winston.format.simple()) }),
  ],
});

export default logger;
