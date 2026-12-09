import { createBankAccount, listBankAccounts, removeBankAccount, updateBankAccount } from './bank-accounts.ts';
import { listChartAccounts } from './chart.ts';
import { createCompany, getCompany, updateCompany } from './companies.ts';
import { getDashboard } from './dashboard.ts';
import { forgetCompanyMemory, listCompanyMemory } from './company-memory.ts';
import {
  checkCounterpartyVies,
  createCounterparty,
  getCounterparty,
  listCounterparties,
  updateCounterparty,
} from './counterparties.ts';
import { createDocument, createFileUploadUrl, createManualDocument } from './document-upload.ts';
import { dismissFinding, listFindings } from './findings.ts';
import { getJob } from './jobs.ts';
import {
  confirmDocument,
  getDocument,
  getNextDocument,
  listCategories,
  updateDocument,
  voidDocument,
} from './documents.ts';
import { listPeriods } from './periods.ts';
import { createProduct, getNextProductCode, getProduct, listProducts, updateProduct } from './products.ts';
import {
  createIssuedInvoice,
  getIssuedInvoice,
  getIssuedInvoicePdf,
  issueInvoice,
  listIssuedInvoices,
  previewIssuedInvoice,
  updateIssuedInvoice,
} from './issued-invoices.ts';
import { getFileDownloadUrl, getFxRate, listVatTreatments } from './reference.ts';
import { lookupEik } from './registry.ts';
import type { ApiRoute } from './route.ts';
import { listSequences, setSequenceStartNumber } from './sequences.ts';
import { getCompanyState, listDeadlines, listTasks, refreshCompany } from './tasks.ts';
import {
  acceptInvitation,
  cancelInvitation,
  createInvitation,
  listInvitations,
  listMembers,
  removeMember,
} from './team.ts';
import {
  acceptCompanyTransfer,
  cancelCompanyTransfer,
  createCompanyTransfer,
  declineCompanyTransfer,
  listCompanyTransfers,
  listWorkspaceTransfers,
} from './transfers.ts';
import { getMe, getWorkspace, renameWorkspace } from './workspaces.ts';

// The registry of the routes ("Договор", INV-106). Every route of the API under /api/v1 is one record here: a "Договор"
// task adds its routes, then runs `pnpm contract:build`.
export const routes: readonly ApiRoute[] = [
  // INV-222: the routes of the first stage (INV-80, INV-82, INV-84, INV-85): the user and his workspace, the team and
  // its invitations, a company, its findings.
  getMe,
  getWorkspace,
  renameWorkspace,
  listMembers,
  removeMember,
  listInvitations,
  createInvitation,
  cancelInvitation,
  acceptInvitation,
  createCompany,
  getCompany,
  updateCompany,
  listFindings,
  dismissFinding,
  // INV-115: the read-only reference routes of a company.
  listVatTreatments,
  getFxRate,
  getFileDownloadUrl,
  // INV-160: the number sequences and their start number.
  listSequences,
  setSequenceStartNumber,
  // INV-133: the upload of a document, the expense without a document and the status of a long operation.
  createFileUploadUrl,
  createDocument,
  createManualDocument,
  getJob,
  // INV-116: the document of the work screen and the categories of a line.
  getDocument,
  updateDocument,
  confirmDocument,
  getNextDocument,
  voidDocument,
  listCategories,
  // INV-135: the company memory, the remembered category of a supplier.
  listCompanyMemory,
  forgetCompanyMemory,
  // INV-150: the products of a company. next-code before {productId}, so a router that matches in order does not read
  // "next-code" as an id.
  listProducts,
  createProduct,
  getNextProductCode,
  getProduct,
  updateProduct,
  // INV-83: the months, the fiscal years and the chart of accounts of a company, read only.
  listPeriods,
  listChartAccounts,
  // INV-92: the bank accounts of a company and their sub-accounts on 503 and 504.
  listBankAccounts,
  createBankAccount,
  updateBankAccount,
  removeBankAccount,
  // INV-86: the deadlines, the tasks and the state of a company, and „Провери сега“.
  listDeadlines,
  listTasks,
  getCompanyState,
  refreshCompany,
  // INV-87: the move of a company into another workspace: the request, its cancel, the lists, the accept and decline.
  createCompanyTransfer,
  listCompanyTransfers,
  cancelCompanyTransfer,
  listWorkspaceTransfers,
  acceptCompanyTransfer,
  declineCompanyTransfer,
  // INV-132: the counterparties of a company and the check of a VAT number in VIES; GET /registry/eik/{eik} of INV-82
  // (outside the company), described here unchanged.
  listCounterparties,
  createCounterparty,
  getCounterparty,
  updateCounterparty,
  checkCounterpartyVies,
  lookupEik,
  // INV-219: the issued invoices: the list, a draft, the preview of the sums, „Издай“ and the PDF. The preview before
  // {invoiceId}, so a router that matches in order does not read "preview" as an id.
  listIssuedInvoices,
  createIssuedInvoice,
  previewIssuedInvoice,
  getIssuedInvoice,
  updateIssuedInvoice,
  issueInvoice,
  getIssuedInvoicePdf,
  // INV-88: the dashboard "Всички фирми", the only read across the companies of a workspace (ADR-002 §5).
  getDashboard,
];
