import { tidyMedicineName as tidy } from '../medications/catalog-utils'

// Complaint names in the catalog are capitalised word by word ("Joint Pain", "Cold/Running Nose").
// This is a suggestion, never applied by itself: only words typed entirely in lower-case letters are
// capitalised. Anything with a capital, a digit or another symbol (abbreviations such as "UTI" or
// "pH", measurements) is kept exactly as typed, and short joining words stay lower case.
const minor = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with'])
export function suggestedComplaintName(name: string) {
  return tidy(name).split(' ').map((word, index) => word.split(/([/-])/).map((part) =>
    /^[a-z]+$/.test(part) && !(index > 0 && minor.has(part)) ? `${part[0]!.toUpperCase()}${part.slice(1)}` : part).join('')).join(' ')
}
