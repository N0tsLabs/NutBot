/**
 * 统一错误类型：带 HTTP 状态码与机器可读 code，方便 API 与 CLI 复用。
 */
export class N0tsError extends Error {
  /** 需要重新配对这类不可恢复错误，客户端据此停止重连 */
  fatal = false;

  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, cause?: unknown }} [options]
   */
  constructor(message, options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = 'N0tsError';
    this.code = options.code || 'internal';
    this.status = options.status || 500;
  }
}

export const badRequest = (message, code = 'bad_request') =>
  new N0tsError(message, { code, status: 400 });

export const unauthorized = (message = '未授权', code = 'unauthorized') =>
  new N0tsError(message, { code, status: 401 });

export const forbidden = (message = '无权限', code = 'forbidden') =>
  new N0tsError(message, { code, status: 403 });

export const notFound = (message = '资源不存在', code = 'not_found') =>
  new N0tsError(message, { code, status: 404 });

export const conflict = (message, code = 'conflict') =>
  new N0tsError(message, { code, status: 409 });

/** 把任意错误规整成 { status, code, message }。 */
export function toHttpError(err) {
  if (err instanceof N0tsError) {
    return { status: err.status, code: err.code, message: err.message };
  }
  return { status: 500, code: 'internal', message: err?.message || '内部错误' };
}
