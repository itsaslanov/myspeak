export const BULB_COLORS = ["#ff4d4d", "#ffb52e", "#3ddc84", "#4d9dff"];

export const bulbColor = (bulb: number) => BULB_COLORS[bulb % BULB_COLORS.length];
