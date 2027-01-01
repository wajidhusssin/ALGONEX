import { randomUUID } from 'node:crypto';

/**
 * Public workspace sessions have no verified account identity. A unique tenant
 * prevents unrelated anonymous sessions from sharing persistent workspace rows.
 */
export const createPublicTraderUserId = () => 'usr_trader_' + randomUUID();
