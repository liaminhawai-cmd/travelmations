/** The ring round each face, and the line they leave as they move. */
export const COLOURS = ['#ff4b33', '#2f8fe8', '#f0a818', '#2fa866', '#a25ddc', '#e5569b', '#17a9a4', '#c8712d', '#6d7fd6', '#8fa52c'];
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0].toUpperCase()).join('') || '?';
