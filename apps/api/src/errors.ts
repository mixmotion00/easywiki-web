export class ApiError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

export const missing = (item: string) => new ApiError(404, 'not_found', `${item} was not found.`);
export const duplicate = (item: string) => new ApiError(409, 'already_exists', `${item} already exists. Choose a different slug.`);
export const unsafe = () => new ApiError(403, 'unsafe_path', 'The requested path is outside the allowed content or uses a symbolic link.');

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}
