/**
 * @returns {{log: Array<any>, logFn: ((message: string) => any)}}
 */
export function customLog() {
  const log = [];
  const logFn = (message) => log.push(message);
  return { log, logFn };
}

/**
 * @returns {{data: {b: boolean, i: number, o: {a: number, b: boolean}}}}
 */
export function customDataResolver() {
  return {
    data: {
      o: { a: 1, b: true },
      b: false,
      i: 42,
    },
  };
}
