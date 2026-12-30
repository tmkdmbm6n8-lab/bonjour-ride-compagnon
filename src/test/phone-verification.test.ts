import { describe, expect, it, vi, afterEach } from 'vitest';
import { contactPhone, normalizePhone, phoneNeedsProof, phoneAccessAllowed } from '../lib/phone-verification';
import { signupPhoneProof, applyPhoneProof, verifyPhoneCode, sendPhoneCode } from '../lib/phone-verification.server';
const id = 'fa2e31db-72b4-472f-83be-7b7f8a52ee68';
afterEach(()=>vi.unstubAllGlobals());
describe('vérification du téléphone',()=>{
  it('normalise les formats mobiles français',()=>{
    expect(normalizePhone('06 12 34 56 78')).toBe('+33612345678');
    expect(normalizePhone('0033 7 12 34 56 78')).toBe('+33712345678');
    expect(normalizePhone('+33 6 12 34 56 78')).toBe('+33612345678');
  });
  it('refuse un numéro fixe ou invalide avant tout envoi',()=>{
    expect(()=>normalizePhone('03 88 00 00 00')).toThrow();
    expect(()=>normalizePhone('123')).toThrow();
  });
  it('tout nouveau numéro exige une preuve, mais pas un changement de format',()=>{
    expect(phoneNeedsProof('0612345678','0712345678')).toBe(true);
    expect(phoneNeedsProof('0612345678','+33612345678')).toBe(false);
    expect(phoneNeedsProof('0612345678','')).toBe(true);
  });
  it('un nouveau compte non vérifié ne peut pas réserver, y compris via API',()=>{
    const profile={phone_verification_required:true};
    expect(phoneAccessAllowed(profile,'/api/rides',true)).toBe(false);
    expect(phoneAccessAllowed(profile,'/api/fleet',true)).toBe(false);
    expect(phoneAccessAllowed(profile,'/api/users/me')).toBe(true);
    expect(phoneAccessAllowed(profile,'/api/users/me/phone/send')).toBe(true);
    expect(phoneAccessAllowed({phone_verification_required:false},'/api/rides')).toBe(true);
  });
  it('n’inscrit pas un téléphone sans une preuve encore valable',async()=>{
    const builder:any={select:()=>builder,eq:()=>builder,maybeSingle:async()=>({data:null})};
    await expect(signupPhoneProof({from:()=>builder},{phoneVerificationId:id,phone:'0612345678',email:'client@example.com'},true)).rejects.toThrow('Validez');
    builder.maybeSingle=async()=>({data:{phone:'+33612345678',verified_at:new Date().toISOString(),expires_at:new Date(Date.now()-1).toISOString(),consumed_at:null}});
    await expect(signupPhoneProof({from:()=>builder},{phoneVerificationId:id,phone:'0612345678',email:'client@example.com'},true)).rejects.toThrow('Validez');
  });
  it('garde le numéro sans code quand les SMS sont en pause',async()=>{
    expect(phoneAccessAllowed({phone_verification_required:true},'/api/rides',false)).toBe(true);
    await expect(signupPhoneProof({},{phone:'06 12 34 56 78',email:'client@example.com'},false)).resolves.toEqual({phone:'+33612345678'});
    expect(contactPhone('+1 (408) 996-1010')).toBe('+14089961010');
    expect(()=>contactPhone('0388000000')).toThrow();
  });
  it('conserve l’ancien numéro lorsque la preuve est absente ou rejetée',async()=>{
    const rpc=vi.fn().mockResolvedValue({error:{message:'invalid'}});
    await expect(applyPhoneProof({rpc},'owner',null,'0712345678')).rejects.toThrow('Vérifiez');
    expect(rpc).not.toHaveBeenCalled();
    const free={select:()=>free,in:()=>free,not:()=>free,neq:()=>free,limit:async()=>({data:[]})};
    await expect(applyPhoneProof({rpc,from:()=>free},'owner',id,'0712345678')).rejects.toThrow('Vérifiez');
  });
  it('ne valide jamais un code refusé par le compteur atomique',async()=>{
    await expect(verifyPhoneCode({rpc:async()=>({data:{error:'Code incorrect.'}})},{scope:'signup',email:'client@example.com',id,code:'000000'})).rejects.toThrow('Code incorrect');
  });
  it('respecte le délai et ne contacte pas GatewayAPI quand le quota refuse',async()=>{
    const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
    vi.stubEnv('GATEWAYAPI_API_KEY','test');vi.stubEnv('LOVABLE_API_KEY','test');
    await expect(sendPhoneCode({rpc:async()=>({data:{error:'Patientez une minute'}})},{scope:'signup',email:'client@example.com',phone:'0612345678',requester:'local'})).rejects.toThrow('Patientez');
    expect(fetcher).not.toHaveBeenCalled();vi.unstubAllEnvs();
  });
});
