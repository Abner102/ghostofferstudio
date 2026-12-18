import {api} from '../lib/api';
import {useEffect} from 'react';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { homePathFor, useAuth } from '../lib/auth';
import { useSite } from '../lib/site';
import { ErrorBox, Field, Logo, Notice, Spinner } from '../components/ui';

function AuthShell({ title, subtitle, children }) {
  const { site } = useSite();
  const img = site?.landing?.heroImages?.[0]?.url;
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col px-4 py-8 sm:px-10">
        <Logo />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <h1 className="text-3xl font-bold text-slate-900">{title}</h1>
          {subtitle && <p className="mt-2 text-slate-600">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-slate-900 lg:block">
        {img && <img src={img} alt="" className="animate-kenburns absolute inset-0 h-full w-full object-cover opacity-40" />}
        <div className="absolute inset-0 bg-gradient-to-br from-blue-950/80 to-slate-950/90" />
        <div className="relative flex h-full flex-col justify-end p-12 text-white">
          <p className="text-gold-gradient text-3xl font-extrabold">{site?.branding?.tagline}</p>
          <p className="mt-3 max-w-md text-slate-300">{site?.landing?.heroSubtitle}</p>
        </div>
      </div>
    </div>
  );
}

function PasswordInput({ id, value, onChange, autoComplete }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input id={id} type={show ? 'text' : 'password'} className="input pr-10" value={value} onChange={onChange} autoComplete={autoComplete} required />
      <button type="button" className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function Login() {
  const { user, login } = useAuth();
  const text = useSite().site?.auth || {};
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [code,enter]=useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={location.state?.from || homePathFor(user)} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(form.email, form.password,code||undefined);
      if(u.mfa){enter('');setBusy(false);return;}
      if(u.role==='main_admin'){navigate('/operations',{replace:true});return;}
      const back = location.state?.from;
      navigate(back && (back.startsWith('/oauth/authorize') || (u.role !== 'super_admin' && u.onboardingStep === 'complete')) ? back : homePathFor(u), { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell title={text.loginTitle || 'Welcome back'} subtitle={text.loginSubtitle}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={error} />
        <Field label="Email address" htmlFor="email">
          <input id="email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" required />
        </Field>
        <Field label="Password" htmlFor="password">
          <PasswordInput id="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
        </Field>
        {code!==null&&<Field label="Check your email for an eight-digit sign-in code" htmlFor="mfa"><input className="input" id="mfa" autoComplete="one-time-code" inputMode="numeric" required maxLength={8} value={code} onChange={e=>enter(e.target.value)}/><button type="button" className="btn btn-sm btn-outline" onClick={()=>enter(null)}>Start again</button></Field>}
        <button className="btn btn-green w-full py-3" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : text.loginButton || 'Log in'}</button>
        <p className="text-center text-sm text-slate-600">New here? <Link to="/register" state={location.state} className="font-semibold text-brand-blue">Create an account</Link></p>
        <p className="text-center text-xs text-slate-500">Forgot your password? Contact support and the team will reset it for you.</p>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const [tracking,setTracking]=useState(false);
  useEffect(()=>{
    const code=new URLSearchParams(window.location.search).get('ref');
    if(!code||!/^[a-f0-9]{24}$/.test(code))return;
    setTracking(true);
    api('/referrals',{method:'POST',body:{code}}).then(r=>{if(r.id)localStorage.setItem('studioReferral',r.id)}).catch(()=>{}).finally(()=>setTracking(false));
  },[]);
  const { user, register } = useAuth();
  const location=useLocation();
  const resume=location.state?.from?.startsWith('/oauth/authorize?')?location.state.from:null;
  const { site } = useSite();
  const text = site?.auth || {};
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', email: '', whatsapp: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={resume||homePathFor(user)} replace />;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const local = {};
    if (form.password !== form.confirmPassword) local.confirmPassword = 'Passwords do not match';
    if (form.password.length < 8) local.password = 'Password must be at least 8 characters';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    setError(null);
    try {
      const referral=localStorage.getItem('studioReferral');
      const u = await register({...form,referral:referral||undefined});
      localStorage.removeItem('studioReferral');
      navigate(resume||homePathFor(u), { replace: true });
    } catch (err) {
      setError(err.message);
      setErrors(err.details && typeof err.details === 'object' ? err.details : {});
      setBusy(false);
    }
  };

  return (
    <AuthShell title={text.registerTitle || 'Create your account'} subtitle={text.registerSubtitle}>
      {site && site.features?.registration === false ? (
        <Notice tone="gold">Registration is closed at the moment. Please check back soon.</Notice>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorBox error={error} />
          <Field label="Full name" htmlFor="fullName" error={errors.fullName}>
            <input id="fullName" className="input" value={form.fullName} onChange={set('fullName')} autoComplete="name" required />
          </Field>
          <Field label="Email address" htmlFor="email" error={errors.email}>
            <input id="email" type="email" className="input" value={form.email} onChange={set('email')} autoComplete="email" required />
          </Field>
          <Field label="WhatsApp number" htmlFor="whatsapp" error={errors.whatsapp} hint="Include your country code, for example +2348012345678">
            <input id="whatsapp" type="tel" className="input" value={form.whatsapp} onChange={set('whatsapp')} autoComplete="tel" required />
          </Field>
          <Field label="Password" htmlFor="password" error={errors.password} hint="At least 8 characters, with letters and numbers">
            <PasswordInput id="password" value={form.password} onChange={set('password')} autoComplete="new-password" />
          </Field>
          <Field label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword}>
            <PasswordInput id="confirmPassword" value={form.confirmPassword} onChange={set('confirmPassword')} autoComplete="new-password" />
          </Field>
          <button className="btn btn-gold w-full py-3" disabled={busy||tracking}>{busy ? <Spinner className="h-4 w-4" /> : text.registerButton || 'Create account'}</button>
          <p className="text-center text-sm text-slate-600">Already registered? <Link to="/login" state={location.state} className="font-semibold text-brand-blue">Log in</Link></p>
        </form>
      )}
    </AuthShell>
  );
}
