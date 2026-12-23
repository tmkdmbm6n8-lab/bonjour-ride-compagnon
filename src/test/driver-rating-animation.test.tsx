import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import DriverRatings from '../components/driver/DriverRatings';
const fixture=vi.hoisted(()=>({data:null as any,fetch:vi.fn()}));
vi.mock('@/hooks/useDriverData',()=>({default:()=>({data:fixture.data,error:null,reload:vi.fn()})}));
vi.mock('@/components/driver/PageHead',()=>({default:({title}:any)=><h1>{title}</h1>}));
afterEach(()=>{cleanup();fixture.fetch.mockReset();});
describe('avis : seuil et consultation sans mutation',()=>{
  it('ne révèle pas les commentaires tant que le détail est verrouillé',()=>{
    const original=Object.freeze({locked:true,count:23,threshold:50,priority:false,comments:[{stars:5,text:'Commentaire confidentiel'}]});fixture.data=original;
    render(<DriverRatings onBack={()=>{}} />);
    expect(screen.queryByText('Commentaire confidentiel')).toBeNull();
    expect(fixture.data).toBe(original);
  });
  it('affiche les avis publiés reçus du serveur sans modifier le nombre',()=>{
    const original=Object.freeze({locked:false,count:50,threshold:50,priority:false,average:5,distribution:[{stars:5,count:50}],comments:[{stars:5,text:'Très bon trajet'}]});fixture.data=original;
    render(<DriverRatings onBack={()=>{}} />);
    expect(screen.getByText('Très bon trajet')).toBeTruthy();
    expect(fixture.data).toBe(original);
  });
});
