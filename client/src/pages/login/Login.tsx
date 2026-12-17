import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useSignIn } from '../../hooks/useAuth';
import { accountService } from '../../services/Account.service';
import { dashboardPathFor } from '../../utils/dashboardRoute';
import { BrandMark } from '../../components/shared/BrandMark';
import { Reveal } from '../../components/shared/Reveal';
import {
  Alert,
  Button,
  Card,
  Modal,
  TextField,
} from '../../components/ui';

const ROLE_NOTES = [
  {
    role: 'Registrars',
    detail: 'Manage master data, run scheduling engines, and publish term timetables.',
  },
  {
    role: 'Department Heads',
    detail: 'Verify faculty loads, room allocations, and submit term readiness.',
  },
  {
    role: 'Professors',
    detail: 'Configure weekly availability, busy blocks, and view personal schedules.',
  },
] as const;

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [isResetPending, setIsResetPending] = useState(false);
  const [resetStatus, setResetStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [remember, setRemember] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);

  const signIn = useSignIn();
  const navigate = useNavigate();

  async function handleForgotPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResetStatus(null);
    setIsResetPending(true);
    try {
      await accountService.forgotPassword(resetEmail);
      setResetStatus({
        type: 'success',
        message:
          'If an account exists for that email, a reset link has been sent.',
      });
      setResetEmail('');
    } catch (err) {
      setResetStatus({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to send reset link.',
      });
    } finally {
      setIsResetPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    try {
      const data = await signIn.mutateAsync({ email, password });
      navigate(dashboardPathFor(data.user));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    }
  }

  return (
    <div className='min-h-dvh bg-surface-secondary lg:grid lg:grid-cols-[1.05fr_0.95fr]'>
      {/* Academic Context Panel with Subtle Moving Vector Backdrop */}
      <aside className='relative hidden min-h-dvh flex-col justify-between overflow-hidden border-r border-border bg-surface p-10 lg:flex xl:p-14'>
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 overflow-hidden'
        >
          <svg
            className='absolute -right-24 -bottom-24 h-[440px] w-[440px] text-apple-green-600/15 animate-float-slow'
            viewBox='0 0 400 400'
            fill='none'
          >
            <circle
              cx='200'
              cy='200'
              r='168'
              stroke='currentColor'
              strokeWidth='1'
              strokeDasharray='6 6'
              className='animate-dash-flow'
            />
            <circle cx='200' cy='200' r='112' stroke='currentColor' strokeWidth='1' />
            <path d='M32 200H368M200 32V368' stroke='currentColor' strokeWidth='0.75' />
          </svg>
        </div>

        <div className='relative z-10 flex items-center justify-between'>
          <Link
            to='/'
            className='flex items-center gap-2.5 font-semibold tracking-tight text-text-primary group'
          >
            <BrandMark
              size='lg'
              className='transition-transform duration-200 group-hover:scale-105'
            />
            <span className='text-base tracking-[-0.015em]'>Schedule Maker</span>
          </Link>

          <Link
            to='/'
            className='inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors'
          >
            <ArrowLeft size={14} aria-hidden='true' />
            Back to Home
          </Link>
        </div>

        <div className='relative z-10 max-w-lg space-y-8 py-10 animate-rise-in'>
          <div className='space-y-4'>
            <h2 className='font-display text-3xl font-semibold leading-[1.12] tracking-[-0.02em] text-text-primary xl:text-4xl'>
              Academic timetable portal for faculty and administration.
            </h2>
            <p className='text-[15px] leading-[1.6] text-text-secondary'>
              Sign in with your institutional account to manage course loads,
              faculty availability, room assignments, and term publication.
            </p>
          </div>

          <div className='divide-y divide-border-light rounded-xl border border-border bg-surface-tertiary/90'>
            {ROLE_NOTES.map((item, index) => (
              <Reveal key={item.role} delay={index * 90}>
                <div className='px-5 py-3.5'>
                  <div className='flex items-center gap-2 text-sm font-semibold text-text-primary'>
                    <CheckCircle2
                      size={15}
                      className='text-apple-green-600 shrink-0'
                      aria-hidden='true'
                    />
                    {item.role}
                  </div>
                  <p className='mt-1 pl-6 text-xs leading-relaxed text-text-secondary'>
                    {item.detail}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>

        <div className='relative z-10 flex items-center justify-between border-t border-border-light pt-6 text-xs text-text-tertiary'>
          <span>Schedule Maker · Academic Timetable System</span>
          <Link
            to='/guide'
            className='inline-flex items-center gap-1.5 font-medium text-text-secondary hover:text-text-primary transition-colors'
          >
            <BookOpen size={13} aria-hidden='true' />
            User Guide
          </Link>
        </div>
      </aside>

      {/* Sign In Form Panel */}
      <main className='flex min-h-dvh flex-col items-center justify-center bg-surface-secondary px-4 py-10 sm:px-6 lg:min-h-0 lg:px-10 xl:px-14'>
        <div className='w-full max-w-[420px] animate-rise-in'>
          <div className='mb-6 flex items-center justify-between lg:hidden'>
            <Link
              to='/'
              className='flex items-center gap-2.5 font-semibold tracking-tight text-text-primary'
            >
              <BrandMark />
              <span className='text-base'>Schedule Maker</span>
            </Link>
            <Link
              to='/'
              className='inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary'
            >
              <ArrowLeft size={14} aria-hidden='true' />
              Home
            </Link>
          </div>

          <Reveal variant='scale' delay={120}>
            <Card className='overflow-hidden border-border shadow-[0_12px_32px_rgba(29,29,31,0.07)]'>
            <div className='h-1 w-full bg-apple-green-600' aria-hidden='true' />

            <div className='border-b border-border px-6 pb-5 pt-6 sm:px-8'>
              <div className='mb-4 flex items-center gap-2.5'>
                <span className='grid h-9 w-9 place-items-center rounded-lg border border-apple-green-200 bg-apple-green-50 text-apple-green-700'>
                  <ShieldCheck size={18} aria-hidden='true' />
                </span>
                <span className='text-xs font-medium text-text-tertiary'>
                  Institutional Portal
                </span>
              </div>
              <h1 className='font-display text-2xl font-semibold tracking-[-0.02em] text-text-primary'>
                {isResetMode ? 'Reset your password' : 'Sign in'}
              </h1>
              <p className='mt-1.5 text-sm text-text-secondary'>
                {isResetMode
                  ? 'Enter your institutional email and we’ll send a reset link.'
                  : 'Enter your credentials to access your role dashboard.'}
              </p>
            </div>

            <div className='space-y-5 px-6 py-6 sm:px-8'>
              {error && <Alert tone='danger'>{error}</Alert>}

              {resetStatus && (
                <Alert
                  tone={resetStatus.type === 'success' ? 'success' : 'danger'}
                >
                  {resetStatus.message}
                </Alert>
              )}

              {isResetMode ? (
                <form onSubmit={handleForgotPassword} className='space-y-4'>
                  <TextField
                    id='reset-email'
                    label='Institutional Email'
                    type='email'
                    value={resetEmail}
                    onChange={(event) => setResetEmail(event.target.value)}
                    placeholder='you@school.edu'
                    autoComplete='email'
                    required
                  />

                  <Button
                    type='submit'
                    loading={isResetPending}
                    icon={<ArrowRight size={17} aria-hidden='true' />}
                    className='w-full'
                  >
                    Send reset link
                  </Button>

                  <Button
                    type='button'
                    variant='ghost'
                    icon={<ArrowLeft size={16} aria-hidden='true' />}
                    className='w-full'
                    onClick={() => {
                      setIsResetMode(false);
                      setResetStatus(null);
                    }}
                  >
                    Back to sign in
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleSubmit} className='space-y-4'>
                  <TextField
                    id='email'
                    label='Institutional Email'
                    type='email'
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder='you@school.edu'
                    autoComplete='email'
                    required
                  />

                  <TextField
                    id='password'
                    label='Password'
                    type='password'
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder='Enter your password'
                    autoComplete='current-password'
                    required
                  />

                  <label className='flex items-center gap-2 text-body-sm text-text-secondary select-none'>
                    <input
                      type='checkbox'
                      checked={remember}
                      onChange={(event) => setRemember(event.target.checked)}
                      className='h-4 w-4 rounded border-border-control text-apple-green-600 accent-apple-green-600'
                    />
                    Remember me on this device
                  </label>

                  <Button
                    type='submit'
                    loading={signIn.isPending}
                    icon={<ArrowRight size={16} aria-hidden='true' />}
                    className='w-full mt-2'
                  >
                    {signIn.isPending
                      ? 'Signing in...'
                      : 'Sign in'}
                  </Button>
                </form>
              )}
            </div>

            <div className='flex items-center justify-between gap-2 border-t border-border bg-surface-tertiary px-6 py-3 text-xs text-text-secondary sm:px-8'>
              <button
                type='button'
                onClick={() => setHelpOpen(true)}
                className='inline-flex min-h-8 items-center gap-1 font-medium text-apple-green-700 transition-colors hover:text-apple-green-800'
              >
                <HelpCircle size={14} aria-hidden='true' />
                Need help?
              </button>
              {!isResetMode && (
                <button
                  type='button'
                  onClick={() => {
                    setIsResetMode(true);
                    setResetEmail(email);
                    setError(null);
                    setResetStatus(null);
                  }}
                  className='inline-flex min-h-8 items-center font-medium text-apple-green-700 transition-colors hover:text-apple-green-800'
                >
                  Forgot password?
                </button>
              )}
            </div>
          </Card>
          </Reveal>

          {import.meta.env.VITE_DEMO_MODE === 'true' && !isResetMode && (
            <Card className='mt-4 border-apple-green-200 bg-apple-green-50/50 p-4'>
              <div className='mb-2.5 flex items-center justify-between gap-2'>
                <span className='text-xs font-semibold uppercase tracking-wide text-apple-green-800'>
                  Demo Accounts
                </span>
                <span className='text-xs text-text-tertiary'>
                  Click a role to auto-fill
                </span>
              </div>
              <div className='grid gap-2'>
                {[
                  {
                    role: 'Registrar',
                    email: 'registrar.demo@cvsu.edu.ph',
                    password: 'TestPass123!',
                  },
                  {
                    role: 'Department Head (DCS)',
                    email: 'roberto.mendoza@cvsu.edu.ph',
                    password: '12345678',
                  },
                  {
                    role: 'Professor (DCS)',
                    email: 'anthony.reyes@cvsu.edu.ph',
                    password: '12345678',
                  },
                ].map((account) => (
                  <button
                    key={account.role}
                    type='button'
                    onClick={() => {
                      setEmail(account.email);
                      setPassword(account.password);
                      setError(null);
                    }}
                    className='flex items-center justify-between gap-3 rounded-control border border-apple-green-200 bg-surface px-3 py-2 text-left transition-colors hover:border-apple-green-600 hover:bg-apple-green-50'
                  >
                    <span className='text-xs font-semibold text-apple-green-800'>
                      {account.role}
                    </span>
                    <span className='truncate text-xs text-text-secondary'>
                      {account.email}
                    </span>
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </main>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title='Need help signing in?'
        size='sm'
      >
        <div className='space-y-4 text-body-sm text-text-secondary'>
          <div>
            <p className='font-semibold text-text-primary'>Forgot your password?</p>
            <p className='mt-1'>
              Use the “Forgot password?” link to request a reset link at your
              institutional email address.
            </p>
          </div>
          <div>
            <p className='font-semibold text-text-primary'>Need account access?</p>
            <p className='mt-1'>
              Accounts are issued by the university. Contact IT Services to
              request or unlock an account.
            </p>
          </div>
          <p className='text-caption text-text-tertiary'>
            Your credentials are verified against the institutional directory and
            never stored in plain text.
          </p>
        </div>
      </Modal>
    </div>
  );
}
