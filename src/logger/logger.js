import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import winston from 'winston';
import { rawLogConsole, rawLogLevel, rawNodeEnv } from '../config/env.config.js';

// Configuración única del logger de ShipNow. El resto del proyecto solo importa
// `logger` y llama a logger.info(), logger.warning(), etc.

// Cuanto menor el número, más grave. Un transport con nivel X registra X y todos los más graves.
export const LOG_LEVELS = Object.freeze({
  fatal: 0,
  error: 1,
  warning: 2,
  info: 3,
  http: 4,
  debug: 5,
});

const LOG_COLORS = Object.freeze({
  fatal: 'bold magenta',
  error: 'red',
  warning: 'yellow',
  info: 'green',
  http: 'cyan',
  debug: 'blue',
});

// Nivel mínimo por defecto según NODE_ENV: en desarrollo se ve todo; en producción, desde info.
const LEVEL_BY_ENV = Object.freeze({
  development: 'debug',
  test: 'warning',
  production: 'info',
});

const ENVIRONMENT = rawNodeEnv in LEVEL_BY_ENV ? rawNodeEnv : 'development';

// LOG_LEVEL pisa el nivel del entorno (ej. LOG_LEVEL=http en producción para ver cada request
// mientras se investiga un problema). Si es inválido se usa el del entorno: la validación de la
// config lo informa como error al arrancar.
const LEVEL = rawLogLevel in LOG_LEVELS ? rawLogLevel : LEVEL_BY_ENV[ENVIRONMENT];

// Los tests escriben en logs/test/: los errores que provocan a propósito (404, 400, el fatal de
// /api/loggerTest…) no se mezclan con los logs de desarrollo.
const LOGS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../logs');
const LOGS_DIR = ENVIRONMENT === 'test' ? path.join(LOGS_ROOT, 'test') : LOGS_ROOT;

// Rotación por tamaño: al llegar al máximo, error.log pasa a error1.log, error2.log… (y combined.log a
// combined1.log…) y se conservan los más recientes. El archivo actual siempre es el que no tiene número.
const ROTATION = Object.freeze({
  ERROR: Object.freeze({ maxsize: 5 * 1024 * 1024, maxFiles: 5, tailable: true }),
  COMBINED: Object.freeze({ maxsize: 20 * 1024 * 1024, maxFiles: 5, tailable: true }),
});

// Winston ignora los errores al abrir sus archivos: con una carpeta sin permiso de escritura (ej. un bind
// mount de otro usuario) la app correría sin dejar ningún log. Se comprueba una sola vez, al arrancar.
const isWritable = (dir) => {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
};
const FILES_ENABLED = isWritable(LOGS_DIR);

// La consola es solo para desarrollo. LOG_CONSOLE=true la habilita también en producción (ej. para leer
// los logs con docker logs) y también se usa si no se puede escribir en logs/. En test siempre queda en
// silencio, para no mezclarse con la salida de Mocha.
const CONSOLE_ENABLED = ENVIRONMENT === 'development' || rawLogConsole === 'true' || !FILES_ENABLED;

// error.log: solo error y fatal, para consultar las fallas después de que ocurrieron.
// combined.log: la actividad general, todo desde el nivel del entorno.
const createFileTransports = () => [
  new winston.transports.File({
    level: 'error',
    dirname: LOGS_DIR,
    filename: 'error.log',
    format: lineFormat({ colors: false }),
    ...ROTATION.ERROR,
  }),
  new winston.transports.File({
    dirname: LOGS_DIR,
    filename: 'combined.log',
    format: lineFormat({ colors: false }),
    ...ROTATION.COMBINED,
  }),
];

winston.addColors(LOG_COLORS);
const colorizer = winston.format.colorize();

// "[warning]" es el nivel más largo: así los mensajes quedan alineados.
const LEVEL_WIDTH = Math.max(...Object.keys(LOG_LEVELS).map((level) => level.length)) + 2;

// 2026-08-01 10:12:03 [info]    Mensaje {"datos":"extra"}
// y, si el log trae un error, su stack en las líneas siguientes.
const lineFormat = ({ colors }) =>
  winston.format.printf(({ timestamp, level, message, stack, ...meta }) => {
    const tag = `[${level}]`.padEnd(LEVEL_WIDTH);
    const extra = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
    const trace = stack ? `\n${stack}` : '';
    return `${timestamp} ${colors ? colorizer.colorize(level, tag) : tag} ${message}${extra}${trace}`;
  });

const baseFormat = winston.format.combine(
  winston.format.errors({ stack: true }),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' })
);

const logger = winston.createLogger({
  levels: LOG_LEVELS,
  level: LEVEL,
  format: baseFormat,
  transports: [
    // Con la consola apagada solo sale lo fatal: si la app no puede arrancar, el motivo tiene que verse
    // también donde se la ejecutó (los archivos quedan dentro del contenedor que acaba de terminar).
    new winston.transports.Console({
      silent: ENVIRONMENT === 'test',
      level: CONSOLE_ENABLED ? undefined : 'fatal',
      format: lineFormat({ colors: ENVIRONMENT === 'development' }),
    }),
    ...(FILES_ENABLED ? createFileTransports() : []),
  ],
});

if (!FILES_ENABLED) {
  logger.warning(`No se puede escribir en ${LOGS_DIR}: los logs salen solo por consola`);
}

export default logger;
