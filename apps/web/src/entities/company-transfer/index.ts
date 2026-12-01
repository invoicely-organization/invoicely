// entities/company-transfer: a request to move a company into another workspace (INV-87): the queries of the pending
// request of a company and of the pending requests into a workspace, and their keys.
export { transferKeys, usePendingTransferOf, usePendingTransfersInto } from './transfer-queries';
export type { CompanyTransfer } from './transfer-queries';
