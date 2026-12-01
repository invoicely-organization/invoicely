// bank (L2): owns import_mappings, bank_statements, bank_transactions, payments, settlements; queue bank.import; uses L0,
// L1, posting. The bank accounts of a company are of companies (ADR-011, 30.11.2026); bank reads them through
// companiesQueries.
// Why: ADR-011 Модули и собственост на данните. Empty until the module's first task; import it only through this file.
export {};
