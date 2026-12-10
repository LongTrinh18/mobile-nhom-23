import { Platform } from 'react-native';

// Loading expo-crypto at startup throws if the installed native app lacks ExpoCrypto.
// Keep browsing/password sessions available, and require secure crypto when it is used.
function nativeCrypto(): typeof import('expo-crypto') {
  try {
    // A synchronous load is required by WebCrypto's synchronous getRandomValues API.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-crypto') as typeof import('expo-crypto');
  } catch (error) {
    if (error instanceof Error && error.message.includes("Cannot find native module 'ExpoCrypto'")) {
      throw new Error('ExpoCrypto is missing from the installed app. Update Expo Go to match the project SDK, or rebuild and reinstall the development build.', { cause: error });
    }
    throw error;
  }
}

// auth-js needs these WebCrypto operations for CSPRNG + PKCE S256 on Hermes.
// Leave the browser's native implementation untouched.
if (Platform.OS !== 'web') {
  const cryptoObject = globalThis.crypto ?? {};
  if (!('getRandomValues' in cryptoObject)) {
    Object.defineProperty(cryptoObject, 'getRandomValues', {
      value: <T extends Parameters<typeof import('expo-crypto').getRandomValues>[0]>(array: T): T =>
        nativeCrypto().getRandomValues(array),
    });
  }
  if (!('subtle' in cryptoObject)) {
    Object.defineProperty(cryptoObject, 'subtle', { value: {
      digest: async (algorithm: string | { name: string }, data: BufferSource) => {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name.toUpperCase() !== 'SHA-256') throw new Error('Unsupported digest algorithm');
        const crypto = nativeCrypto();
        return crypto.digest(crypto.CryptoDigestAlgorithm.SHA256, data);
      },
    } });
  }
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: cryptoObject });
}
