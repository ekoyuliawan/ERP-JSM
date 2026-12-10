const monthFormat = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' });

/** Indonesian month names, January first: monthNames[0] is "Januari". */
export const monthNames = Array.from({ length: 12 }, (_, i) =>
  monthFormat.format(Date.UTC(2000, i, 1)),
);

/** Months as Select options, valued 1 (Januari) to 12 (Desember) like the API. */
export const monthOptions = monthNames.map((label, i) => ({ label, value: i + 1 }));
