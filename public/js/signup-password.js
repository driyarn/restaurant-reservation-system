export const signupPasswordRequirements='Use 8–20 characters with at least one uppercase letter (A–Z), one lowercase letter (a–z), one number (0–9), and one symbol (for example !, @ or #).';
export function validSignupPassword(password){
 return typeof password==='string'&&password.length>=8&&password.length<=20
  &&/[A-Z]/.test(password)&&/[a-z]/.test(password)&&/[0-9]/.test(password)
  &&/[\p{P}\p{S}]/u.test(password)&&!/[\r\n]/.test(password);
}
export function signupPassword(password,input){
 if(!validSignupPassword(password)){
  input?.setAttribute('aria-invalid','true');
  throw new Error(signupPasswordRequirements);
 }
 // Credentials remain literal: never trim, rewrite, or interpolate into SQL.
 return password;
}
