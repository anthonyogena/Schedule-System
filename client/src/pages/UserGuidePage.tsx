import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, GraduationCap } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CardTitle, PageHeader } from '../components/ui';
import { useMe } from '../hooks/useAuth';
import { dashboardPathFor } from '../utils/dashboardRoute';

const SECTIONS = [
  {
    title: 'Students',
    items: [
      'Open the published schedule lookup from the sign-in page.',
      'Search by section to see class times, rooms, and professors.',
      'Use the term shown at the top to confirm you are viewing the current schedule.',
    ],
  },
  {
    title: 'Professors',
    items: [
      'Open Schedule Preferences and set your weekly availability.',
      'Add preferred subjects and sections, then submit for review.',
      'Track the review status of each submission and revise rejected preferences.',
      'Check My assignments and My schedules for your final teaching load.',
    ],
  },
  {
    title: 'Department Heads',
    items: [
      'Review submitted preferences in the Submissions tab.',
      'Publish or reject preferences, adding notes when rejecting.',
      'Manage faculty assignments and set sync or async delivery modality.',
      'Open My Preferences and My Schedules to teach and manage your own load.',
    ],
  },
  {
    title: 'Registrars',
    items: [
      'Keep Master Data current: departments, professors, rooms, subjects, and sections.',
      'Download the import template, preview a spreadsheet, then commit the rows you want.',
      'Generate a schedule for the active term and resolve any unplaced meetings.',
      'Publish the timetable, then export it as CSV, Excel, or PDF.',
    ],
  },
];

export default function UserGuidePage() {
  const navigate = useNavigate();
  const { data: user } = useMe({ enabled: true });

  const goBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(user ? dashboardPathFor(user) : '/');
    }
  };

  return (
    <div className='min-h-screen bg-surface-secondary'>
      <main className='mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:py-12'>
        <PageHeader
          eyebrow='User Guide'
          title='How to use the Scheduling System'
          description='Quick start for students, professors, department heads, and registrars.'
          actions={
            <Button
              variant='secondary'
              icon={<ArrowLeft size={16} aria-hidden='true' />}
              onClick={goBack}
              className='w-full sm:w-auto'
            >
              Back
            </Button>
          }
        />

        <div className='flex items-center gap-2 text-body-sm text-text-secondary'>
          <BookOpen size={16} className='text-apple-green-700' aria-hidden='true' />
          Pick the section that matches your role.
        </div>

        <div className='grid gap-4 md:grid-cols-2'>
          {SECTIONS.map((section) => (
            <Card key={section.title}>
              <CardHeader>
                <CardTitle>{section.title}</CardTitle>
              </CardHeader>
              <CardBody>
                <ol className='list-decimal space-y-2 pl-5 text-body-sm text-text-secondary'>
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              </CardBody>
            </Card>
          ))}
        </div>

        <Card>
          <CardBody>
            <p className='text-body-sm text-text-secondary'>
              <span className='font-medium text-text-primary'>
                Forgot your password?
              </span>{' '}
              Use <span className='font-medium text-text-primary'>Forgot password?</span>{' '}
              on the Login screen to receive a reset link by email. If the email
              does not arrive, contact the Registrar to have your account reset.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
            <div className='flex items-start gap-2'>
              <GraduationCap
                size={18}
                className='mt-0.5 shrink-0 text-apple-green-700'
                aria-hidden='true'
              />
              <p className='text-body-sm text-text-secondary'>
                Looking for your section&apos;s published classes? Use the student
                schedule lookup on the sign-in page.
              </p>
            </div>
            <Button
              variant='secondary'
              onClick={() => navigate('/student')}
              className='w-full sm:w-auto'
            >
              Student lookup
            </Button>
          </CardBody>
        </Card>
      </main>
    </div>
  );
}
