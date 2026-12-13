import { useState } from 'react';
import {
  BookOpen,
  CheckCircle,
  Clock,
  Plus,
  Send,
} from 'lucide-react';
import { useProfessorPreferences, useSubmitProfessorPreference } from '../../hooks/Professor.hooks';
import { useToast } from '../../hooks/useToast';
import ProfessorAvailabilityGrid from './components/ProfessorAvailabilityGrid';
import ProfessorCoursePreferenceForm from './components/ProfessorCoursePreferenceForm';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  SegmentedControl,
  StatCard,
  type SegmentedOption,
} from '../../components/ui';

type Tab = 'availability' | 'preferences' | 'submission';

const SUBMISSION_STATUS_ORDER = {
  rejected: 0,
  submitted: 1,
  published: 2,
  draft: 3,
} as const;

const SUBMISSION_STATUS_BADGE = {
  draft: { label: 'Draft', tone: 'neutral' as const },
  submitted: { label: 'Submitted', tone: 'warning' as const },
  published: { label: 'Approved · Published', tone: 'success' as const },
  rejected: { label: 'Rejected', tone: 'danger' as const },
};

export default function ProfessorPreferenceDashboard() {
  const [activeTab, setActiveTab] = useState<Tab>('availability');
  const { data: preferences, isLoading, refetch } = useProfessorPreferences({ enabled: true });
  const submitMutation = useSubmitProfessorPreference();
  const toast = useToast();

  const totalCount = preferences?.length ?? 0;
  const draftCount = preferences?.filter((p) => p.status === 'draft').length ?? 0;
  const submittedCount = preferences?.filter((p) => p.status === 'submitted').length ?? 0;
  const publishedCount = preferences?.filter((p) => p.status === 'published').length ?? 0;
  const rejectedCount = preferences?.filter((p) => p.status === 'rejected').length ?? 0;
  const drafts = preferences?.filter((p) => p.status === 'draft') ?? [];

  const handleSubmitAll = async () => {
    if (drafts.length === 0) return;
    try {
      await Promise.all(
        drafts.map((pref) => submitMutation.mutateAsync(pref.id))
      );
      toast.addToast({
        type: 'success',
        title: 'Preferences submitted',
        description: 'Your department head can now review them.',
      });
      await refetch();
    } catch (error) {
      toast.addToast({
        type: 'error',
        title: 'Could not submit preferences',
        description:
          error instanceof Error ? error.message : 'Please try again.',
      });
    }
  };

  const tabs: SegmentedOption<Tab>[] = [
    { value: 'availability', label: 'Availability' },
    { value: 'preferences', label: 'Course Preferences', count: totalCount },
    {
      value: 'submission',
      label: 'Submission',
      count: submittedCount + publishedCount + rejectedCount,
    },
  ];

  const header = (
    <PageHeader
      title='Schedule Preferences'
      description='Manage your availability and course preferences for the active term.'
    />
  );

  if (isLoading) {
    return (
      <section className='w-full space-y-3 sm:space-y-6'>
        {header}
        <div className='grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4'>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className='h-20 animate-pulse rounded-card border border-border bg-surface-secondary sm:h-[104px]'
            />
          ))}
        </div>
        <div className='h-10 w-full animate-pulse rounded-control bg-surface-secondary sm:w-96' />
        <div className='h-72 animate-pulse rounded-card border border-border bg-surface-secondary' />
      </section>
    );
  }

  return (
    <section className='w-full space-y-3 sm:space-y-6'>
      {header}

      <div className='flex flex-wrap gap-3 sm:grid sm:grid-cols-2 xl:grid-cols-4'>
        <StatCard
          label='Total Preferences'
          value={totalCount}
          hint='Across all subjects'
          icon={BookOpen}
          className='max-sm:basis-[calc(50%-0.375rem)] max-sm:min-w-0 max-sm:p-3'
        />
        <StatCard
          label='Draft'
          value={draftCount}
          hint={draftCount > 0 ? 'Ready to submit' : 'Nothing pending'}
          icon={Clock}
          className='max-sm:basis-[calc(50%-0.375rem)] max-sm:min-w-0 max-sm:p-3'
        />
        <StatCard
          label='Submitted'
          value={submittedCount}
          hint='Awaiting department head review'
          icon={Send}
          className='max-sm:basis-[calc(50%-0.375rem)] max-sm:min-w-0 max-sm:p-3'
        />
        <StatCard
          label='Published'
          value={publishedCount}
          hint='Used for schedule generation'
          icon={CheckCircle}
          className='max-sm:basis-[calc(50%-0.375rem)] max-sm:min-w-0 max-sm:p-3'
        />
      </div>

      <SegmentedControl
        label='Preference sections'
        options={tabs}
        value={activeTab}
        onChange={setActiveTab}
        className='w-full sm:w-fit'
      />

      {activeTab === 'availability' && (
        <ProfessorAvailabilityGrid onChange={() => refetch()} />
      )}

      {activeTab === 'preferences' && (
        <ProfessorCoursePreferenceForm onChange={() => refetch()} />
      )}

      {activeTab === 'submission' && (
        <div className='space-y-3'>
          {totalCount === 0 ? (
            <EmptyState
              icon={BookOpen}
              title='No preferences yet'
              description='Create your availability and course preferences to help the registrar build a schedule that works for you.'
              action={
                <Button
                  onClick={() => setActiveTab('availability')}
                  icon={<Plus size={16} />}
                >
                  Set up availability
                </Button>
              }
            />
          ) : (
            <>
              {draftCount > 0 && (
                <Alert
                  tone='warning'
                  title='Draft preferences need submission'
                  action={
                    <Button
                      size='sm'
                      variant='secondary'
                      onClick={() => setActiveTab('preferences')}
                    >
                      Review drafts
                    </Button>
                  }
                >
                  You have {draftCount} draft preference{draftCount !== 1 ? 's' : ''} that
                  have not been submitted for review yet.
                </Alert>
              )}

              {submittedCount > 0 && (
                <Alert tone='info' title={`${submittedCount} preference${submittedCount !== 1 ? 's' : ''} under review`}>
                  Your department head is currently reviewing these submissions.
                </Alert>
              )}

              {publishedCount > 0 && (
                <Alert tone='success' title={`${publishedCount} preference${publishedCount !== 1 ? 's' : ''} published`}>
                  Published preferences are used when the registrar generates the schedule.
                </Alert>
              )}

              {rejectedCount > 0 && (
                <Alert tone='danger' title={`${rejectedCount} preference${rejectedCount !== 1 ? 's' : ''} rejected`}>
                  Review the feedback from your department head and update your preferences.
                </Alert>
              )}

              {draftCount === 0 && submittedCount === 0 && rejectedCount === 0 && (
                <Alert tone='success' title='All caught up'>
                  Every preference has been published. There is nothing waiting for
                  submission or review.
                </Alert>
              )}

              {draftCount === 0 && submittedCount > 0 && (
                <Alert tone='success' title='Submission complete'>
                  All preferences have been submitted for Department Head review.
                </Alert>
              )}

              <div className='flex flex-wrap items-center gap-2'>
                <Button
                  onClick={handleSubmitAll}
                  disabled={draftCount === 0 || submitMutation.isPending}
                  loading={submitMutation.isPending}
                  icon={<Send size={16} aria-hidden='true' />}
                >
                  {draftCount === 0
                    ? 'All preferences submitted'
                    : `Submit ${draftCount} pending preference${
                        draftCount === 1 ? '' : 's'
                      }`}
                </Button>
                {draftCount === 0 && (
                  <span className='text-caption text-text-tertiary'>
                    New preferences are created as drafts until you submit them.
                  </span>
                )}
              </div>

              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Preference status</CardTitle>
                    <p className='mt-1 text-body-sm text-text-secondary'>
                      Current review status for each subject preference this term.
                    </p>
                  </div>
                </CardHeader>
                <CardBody className='divide-y divide-border-light p-0'>
                  {[...(preferences ?? [])]
                    .sort(
                      (a, b) =>
                        (SUBMISSION_STATUS_ORDER[a.status] ?? 9) -
                          (SUBMISSION_STATUS_ORDER[b.status] ?? 9) ||
                        a.subject_code.localeCompare(b.subject_code)
                    )
                    .map((pref) => {
                      const badge = SUBMISSION_STATUS_BADGE[pref.status];
                      const timestamp = pref.published_at || pref.submitted_at;
                      const canEdit =
                        pref.status === 'draft' || pref.status === 'rejected';
                      return (
                        <div
                          key={pref.id}
                          className='flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between'
                        >
                          <div className='min-w-0 space-y-0.5'>
                            <p className='text-body-sm font-medium text-text-primary'>
                              {pref.subject_code} · {pref.subject_title}
                            </p>
                            {pref.subject_description?.trim() && (
                              <p className='line-clamp-1 text-caption text-text-secondary'>
                                {pref.subject_description.trim()}
                              </p>
                            )}
                            <p className='text-caption text-text-tertiary'>
                              {pref.section_name || 'Any section'}
                              {timestamp
                                ? ` · ${new Date(timestamp).toLocaleDateString()}`
                                : ''}
                            </p>
                            {pref.review_notes && (
                              <p
                                className={
                                  pref.status === 'rejected'
                                    ? 'text-caption text-danger'
                                    : 'text-caption text-text-secondary'
                                }
                              >
                                Reviewer notes: {pref.review_notes}
                              </p>
                            )}
                          </div>
                          <div className='flex shrink-0 items-center gap-2'>
                            <Badge tone={badge.tone} size='sm'>
                              {badge.label}
                            </Badge>
                            {canEdit && (
                              <Button
                                size='sm'
                                variant='secondary'
                                onClick={() => setActiveTab('preferences')}
                              >
                                Edit
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </CardBody>
              </Card>
            </>
          )}
        </div>
      )}
    </section>
  );
}
