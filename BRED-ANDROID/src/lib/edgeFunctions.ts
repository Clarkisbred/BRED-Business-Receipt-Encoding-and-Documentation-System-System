export async function functionFailure(error: Error): Promise<Error> {
  const context = 'context' in error ? error.context : null;
  if (context instanceof Response) {
    const payload: unknown = await context.clone().json();
    if (payload && typeof payload === 'object' && 'error' in payload
      && typeof payload.error === 'string' && payload.error.trim()) {
      return new Error(payload.error);
    }
  }
  return new Error(error.message);
}
