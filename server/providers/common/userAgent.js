/** Identify each provider while keeping the project contact URL consistent. */
export function providerUserAgent(name) {
  return `ahm3nix-osint-${name}-proxy/1.0 (+https://github.com/ahm3nix/ahm3nix-osint)`;
}
