export const withOneRetry = async <T>(read: () => Promise<T>, onRetry?: () => void): Promise<T> => {
  try {
    return await read();
  } catch (firstError) {
    onRetry?.();
    try {
      return await read();
    } catch (error) {
      throw error instanceof Error && error.cause === undefined
        ? Object.assign(error, { cause: firstError })
        : error;
    }
  }
};
