import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Property } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui';
import { Universidades } from './Admin';

/** Panel del especialista: solo crea universidades e inmuebles. */
export default function Especialista() {
  const { user } = useAuth();
  const [mine, setMine] = useState<Property[]>([]);
  useEffect(() => { api<Property[]>('/owner/properties').then(setMine).catch(() => {}); }, []);
  return (
    <div className="page">
      <div className="adminhero spec">
        <div><span className="kick">Panel del especialista</span><h1>Hola, {user?.full_name.split(' ')[0]}</h1>
          <p>Registra universidades y publica inmuebles. El superadministrador revisa cada inmueble antes de que aparezca en el sitio.</p></div>
        <Icon n="star" s={64} w={1.2} />
      </div>
      <div className="kpis">
        <Link className="kpi k-terra" to="/propietario/publicar"><span className="ki"><Icon n="plus" s={20} /></span><b>Publicar</b><span>Nuevo inmueble</span></Link>
        <Link className="kpi k-blue" to="/propietario"><span className="ki"><Icon n="home" s={20} /></span><b>{mine.length}</b><span>Inmuebles creados</span></Link>
        <Link className="kpi k-amber" to="/propietario"><span className="ki"><Icon n="eye" s={20} /></span><b>{mine.filter(p => p.status === 'pending').length}</b><span>En revisión</span></Link>
        <Link className="kpi k-green" to="/propietario"><span className="ki"><Icon n="check" s={20} /></span><b>{mine.filter(p => p.status === 'published').length}</b><span>Publicados</span></Link>
      </div>
      <h2>Universidades</h2>
      <Universidades canDelete={false} />
    </div>
  );
}
