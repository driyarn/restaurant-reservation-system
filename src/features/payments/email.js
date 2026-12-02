const clean=value=>String(value??'—').replace(/[<>]/g,'');
const php=centavos=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(centavos||0)/100);
const when=value=>value?new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'full',timeStyle:'short'}).format(new Date(value)):'—';

export function refundEmail({booking,refund},appUrl){
 const name=booking.kind==='event'?booking.events?.title:booking.kind==='package'?booking.packages?.title:booking.package_title;
 const venue=booking.kind==='event'?booking.events?.venue:booking.resources?.label;
 const subject=`Your refund has been recorded · ${clean(name||'Reservation')}`;
 const text=[`Hello ${clean(booking.profiles?.display_name||'Customer')},`,'','Your refund has been confirmed and recorded. Details:',
  '',`Booking ID: ${clean(booking.id)}`,`Reservation type: ${clean(booking.kind)}`,`Reservation: ${clean(name)}`,
  `Date and time: ${when(booking.starts_at)} to ${when(booking.ends_at)}`,`Venue: ${clean(venue)}`,
  `Guests: ${clean(booking.guests)}`,`Booking total: ${php(booking.total_centavos)}`,`Booking status: ${clean(booking.status)}`,
  `Refund amount: ${php(refund.amount_centavos)}`,
  `Refund method: ${clean(refund.method||'')}`,`Provider refund reference: ${clean(refund.provider_refund_id||'Not applicable')}`,
  `Reason: ${clean(refund.reason)}`,`Recorded: ${when(refund.created_at)}`,'',`View your reservations: ${appUrl}/#/reservations`,'','Krusty Krab Restaurant'].join('\n');
 return {subject,text};
}
