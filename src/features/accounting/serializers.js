import {csv} from './csv.js';
import {transactionColumns,transactionsWorkbook} from './workbook.js';

// Each serializer supplies filename, contentType, and serialize(transactions).
export const accountingSerializers = Object.freeze({
  csv: {
    filename: 'package-transactions.csv',
    contentType: 'text/csv',
    serialize: transactions => csv(transactions, transactionColumns)
  },
  xlsx: {
    filename: 'all-transactions.xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    serialize: transactionsWorkbook
  }
});
