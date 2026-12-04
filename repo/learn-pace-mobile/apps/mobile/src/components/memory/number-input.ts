export function parseDecimalInput(input: string, decimal: boolean): number | undefined {
  const value = input.trim().replace(",", ".");
  if (!(decimal ? /^(?:\d+(?:\.\d*)?|\.\d+)$/ : /^\d+$/).test(value)) return;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
