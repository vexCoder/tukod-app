import {MIN_AUTO_COMPACT} from '@tukod/infra-agent';
import {z} from 'zod';

/**
 * When a coding agent compacts on its own: never, where it's tuned to, or
 * once it holds this many tokens. `null` leaves it to the defaults.
 */
export const autoCompact = z
  .union([
    z.literal('off'),
    z.literal('auto'),
    z.number().int().min(MIN_AUTO_COMPACT),
  ])
  .nullable();

/** The most pictures one message or comment carries. */
export const MOST_IMAGES = 8;

/**
 * Pictures sent with a message or comment, like a pasted screenshot: each a
 * PNG, JPEG, GIF or WebP, in base64, up to about 10 MB.
 */
export const images = z
  .array(
    z.object({
      mimeType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
      data: z
        .string()
        .min(1)
        .max(14_000_000)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
      name: z.string().max(255).optional(),
    }),
  )
  .max(MOST_IMAGES)
  .optional();

/** The files sent with a message or comment, by where `sentFiles.keep` put them. */
export const files = z.array(z.string().min(1)).optional();
