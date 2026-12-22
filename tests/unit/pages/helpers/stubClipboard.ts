// jsdom ships no navigator.clipboard; copy tests stub the platform API
// directly (undefined models the API being absent).
export const stubClipboard = (writeText?: (text: string) => Promise<void>) => {
  Object.defineProperty(navigator, 'clipboard', {
    value: writeText ? { writeText } : undefined,
    configurable: true,
  });
};
