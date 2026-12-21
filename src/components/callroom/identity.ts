/**
 * Every user gets a consistent gradient identity derived from their name,
 * the way Slack / Discord / iMessage assign profile colors.
 *
 * Deliberately muted: dark, low-saturation tones so the emoji carries the
 * personality and the UI stays calm instead of rainbow.
 */
const IDENTITY_GRADIENTS: Array<[string, string]> = [
  ["#3e4256", "#474b63"],
  ["#374552", "#3f5060"],
  ["#36484a", "#3e5457"],
  ["#4a4539", "#544e41"],
  ["#4c3f49", "#574852"],
  ["#3c4739", "#445143"],
  ["#4d413b", "#584a42"],
  ["#453f52", "#4f485d"],
  ["#3a4550", "#434f5c"],
  ["#49443f", "#544e48"],
];

export function identityFor(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const [from, to] = IDENTITY_GRADIENTS[hash % IDENTITY_GRADIENTS.length];
  return {
    from,
    to,
    /** whisper of tint for card backgrounds */
    tint: `linear-gradient(145deg, ${from}26 0%, ${to}1a 55%, #0d0d1100 100%)`,
    /** dark muted bubble for avatars */
    solid: `linear-gradient(145deg, ${from}, ${to})`,
  };
}
