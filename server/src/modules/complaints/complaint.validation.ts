import { z } from 'zod'
import { paginationFields } from '../../shared/utils/pagination.js'

const singleLine = (value: string) => [...value].every((character) => {
  const code = character.codePointAt(0)!
  return code === 9 || (code >= 32 && (code < 127 || code > 159))
})
// A complaint name as staff see it in the picker: trimmed, runs of spaces made single. Case is kept
// as typed; uniqueness ignores it ("headache" and "Headache" are the same complaint).
export const complaintNameSchema = z.string().max(600).refine(singleLine)
  .transform((value) => value.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(200))

export const createComplaintSchema = z.object({ name: complaintNameSchema }).strict()
export const complaintIdSchema = z.object({ id: z.uuid() }).strict()
export const complaintQuerySchema = z.object({
  ...paginationFields,
  status: z.enum(['active', 'inactive', 'all']).default('active'),
  search: z.string().max(300).refine(singleLine).transform((value) => value.replace(/\s+/g, ' ').trim()).pipe(z.string().max(100)).optional(),
}).strict()

export type CreateComplaintInput = z.infer<typeof createComplaintSchema>
export type ComplaintQuery = z.infer<typeof complaintQuerySchema>
