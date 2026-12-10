// Every tool of E3 (contract §7.3, §7.5): the moments and the booking, and every `propose_*`. Importing this file defines
// their kinds (defineKind), so « Confirmer » finds them: the loop (E1) gathers these tools with the others. Owner: E3.
import type { Tool } from '../registry.ts';
import { suggestMoments } from '../book/moments.ts';
import { proposeBooking } from './booking.ts';
import { proposeMove, proposeMoves, proposeDayOrder } from './move.ts';
import { proposeCancel, proposeJobChange, proposeWork, proposeWalkIn } from './job.ts';
import { proposeInvoice, proposePayment, proposeExpense, proposeStock } from './money.ts';
import { proposeText, proposeDayTexts, proposeTold } from './texts.ts';
import { proposeCustomer, proposeVehicle, proposeNote, proposeQuote } from './files.ts';

export const TOOLS: Tool[] = [
  suggestMoments, proposeBooking, proposeWalkIn, proposeCustomer, proposeVehicle,
  proposeMove, proposeMoves, proposeDayOrder, proposeCancel, proposeJobChange, proposeWork, proposeNote, proposeTold,
  proposeInvoice, proposePayment, proposeExpense, proposeStock, proposeQuote, proposeText, proposeDayTexts
];
