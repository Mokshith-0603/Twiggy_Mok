// Deliberately narrow extraction: ambiguous language stays with the clarifying agent.
export function namedDish(text: string) {
  return text
    .toLowerCase()
    .match(
      /\b(?:chicken|paneer|mutton|egg|veg)\s+biryanis?\b|\bprawns?\s+curry\b|\begg\s+fried\s+rice\b/,
    )?.[0]
    .replace(/biryanis\b/, "biryani")
    .replace(/prawns\b/, "prawn");
}
export function matchesDish(name: string, request: string) {
  const terms = namedDish(request);
  return (
    !terms ||
    terms.split(/\s+/).every((word) => name.toLowerCase().includes(word))
  );
}
export function namedRestaurant(text: string) {
  const value = text.match(/\bfrom\s+([^,\n]+?\b\d+)\b/i)?.[1]?.trim();
  return value && /\d/.test(value) && value.length < 100 ? value : undefined;
}
export function matchesRestaurant(name: string, request: string) {
  const restaurant = namedRestaurant(request);
  return (
    !restaurant ||
    name.toLowerCase().replace(/\s+/g, " ") ===
      restaurant.toLowerCase().replace(/\s+/g, " ")
  );
}
