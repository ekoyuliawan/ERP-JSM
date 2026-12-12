package finance

// Lines as a Closing Entry posts them, for the Posting Engine tests.

// AsClosingBalance marks l as zeroing a Revenue or Expense balance.
func AsClosingBalance(l JournalRequestLine) JournalRequestLine {
	l.closing = closingBalance
	return l
}

// AsClosingRetained marks l as the counter line to the RETAINED_EARNINGS Account.
func AsClosingRetained(l JournalRequestLine) JournalRequestLine {
	l.closing = closingRetained
	return l
}
