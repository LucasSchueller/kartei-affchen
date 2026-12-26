import { z } from 'zod';

export const mnemonicLetterSchema = z.looseObject({
  /** Stable, never reused. */
  id: z.string(),
  letter: z.string(),
  meaning: z.string(),
});

export const mnemonicFieldsSchema = z.looseObject({
  /** The memory word, e.g. an acronym. */
  word: z.string(),
  prompt: z.string(),
  letters: z.array(mnemonicLetterSchema).default([]),
});

export type MnemonicLetter = z.infer<typeof mnemonicLetterSchema>;
export type MnemonicFields = z.infer<typeof mnemonicFieldsSchema>;
