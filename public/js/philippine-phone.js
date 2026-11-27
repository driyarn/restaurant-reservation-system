export function isPhilippineMobileDigits(value){
 return typeof value==='string'&&/^9\d{9}$/.test(value);
}

export function isPhilippineMobileE164(value){
 return typeof value==='string'&&/^\+639\d{9}$/.test(value);
}

export function toPhilippineMobileE164(value){
 if(value==='')return '';
 return isPhilippineMobileDigits(value)?`+63${value}`:null;
}

export function profilePhoneDigits(value){
 const phone=String(value||'').trim();
 if(/^\+639\d{9}$/.test(phone))return phone.slice(3);
 if(/^09\d{9}$/.test(phone))return phone.slice(1);
 return isPhilippineMobileDigits(phone)?phone:'';
}
