// Every reading tool of Muse (contract §7.1), for E1's registry: the days and appointments, the customers and their
// texts, the money and the stock, the team and the settings. Owner: E2.
import type { Tool } from '../registry.ts';
import { TOOLS as JOBS } from './jobs.ts';
import { TOOLS as CUSTOMERS } from './customers.ts';
import { TOOLS as MONEY } from './money.ts';
import { TOOLS as TEAM } from './team.ts';

export const TOOLS: Tool[] = [...JOBS, ...CUSTOMERS, ...MONEY, ...TEAM];
