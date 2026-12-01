const safe=value=>String(value??'—').replace(/[<>]/g,'');
const php=centavos=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(centavos||0)/100);
const schedule=value=>value?new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'full',timeStyle:'short'}).format(new Date(value)):'—';

export function bookingEmail(booking,kind,appUrl){
 const name=booking.profiles?.display_name||booking.customer_name||'Customer';
 const label=booking.kind==='table'?'Table reservation':booking.kind==='event'?'Event registration':'Private dining package';
 const subject=kind==='confirmed'?'Your booking is confirmed':'Your booking receipt';
 const text=[`Hello ${safe(name)},`,'',kind==='confirmed'?'Your booking has been confirmed.':'We received your booking. Here are the complete details:', '',
  `Booking ID: ${safe(booking.id)}`,`Type: ${label}`,`Offering: ${safe(booking.package_title||booking.events?.title||booking.packages?.title)}`,
  `Date and time: ${schedule(booking.starts_at)}`,`Guests: ${safe(booking.guests)}`,
  `Venue / table: ${safe(booking.venue||booking.resources?.label||booking.events?.venue)}`,`Status: ${safe(kind==='confirmed'?'Confirmed':booking.status)}`,
  `Total: ${php(booking.total_centavos)}`,`Paid: ${php(booking.paid_centavos)}`,`Balance: ${php(booking.outstanding_centavos)}`,
  `Occasion / notes: ${safe(booking.notes||'None')}`,'',`View your reservations: ${appUrl}/#/reservations`,'','Krusty Krab Restaurant'].join('\n');
 return {subject:`${subject} · ${safe(booking.package_title||label)}`,text};
}
