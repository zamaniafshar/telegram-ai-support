import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../app/SessionProvider';
import { Button } from '../../components/ui';
import { request } from '../../core/api';
import type { AnswerContinuations, ExactAnswerItem } from '../../core/types';

type PathDraft = AnswerContinuations['options'][number] & { key: number };
type ContinuationDraft = Omit<AnswerContinuations, 'options'> & { options: PathDraft[] };

export function continuationDraft(saved?: AnswerContinuations | null): ContinuationDraft {
  return {
    clarification: saved?.clarification ?? '',
    recovery: saved?.recovery ?? '',
    options: saved?.options.map((option, key) => ({ ...option, key })) ?? [],
  };
}

export function continuationPayload(draft: ContinuationDraft): AnswerContinuations | null {
  if (!draft.options.length) return null;
  return {
    clarification: draft.clarification,
    recovery: draft.recovery,
    options: draft.options.map(({ meaning, targetId }) => ({ meaning, targetId })),
  };
}

export function ContinuationEditor({
  value,
  onChange,
}: {
  value: ContinuationDraft;
  onChange: (value: ContinuationDraft) => void;
}) {
  const { businessPath } = useSession();
  const fallbackNoteId = useId();
  const targets = useQuery({
    queryKey: ['knowledge', businessPath(''), ''],
    queryFn: () => request<{ exactAnswers?: ExactAnswerItem[] }>(businessPath('/knowledge')),
    enabled: value.options.length > 0,
  });
  const activeAnswers = targets.data?.exactAnswers?.filter((answer) => answer.isActive) ?? [];

  const updateOption = (key: number, patch: Partial<Pick<PathDraft, 'meaning' | 'targetId'>>) =>
    onChange({
      ...value,
      options: value.options.map((option) =>
        option.key === key ? { ...option, ...patch } : option,
      ),
    });

  return (
    <fieldset className="continuation-editor" dir="rtl">
      <legend>ادامه گفتگو</legend>
      <p className="muted">
        برای هر منظوری که مشتری ممکن است بیان کند، یک پاسخ تأییدشده انتخاب کنید.
      </p>
      {value.options.length > 0 && targets.isPending && (
        <p role="status" className="muted">
          در حال بارگیری پاسخ‌های تأییدشده…
        </p>
      )}
      {value.options.length > 0 && targets.isError && (
        <div className="continuation-actions">
          <span role="alert" className="field-error">
            پاسخ‌های تأییدشده بارگیری نشدند.
          </span>
          <Button type="button" onClick={() => void targets.refetch()}>
            تلاش دوباره
          </Button>
        </div>
      )}
      {value.options.map((option, index) => {
        const selected = activeAnswers.find((answer) => answer.id === option.targetId);
        return (
          <fieldset className="continuation-path" key={option.key}>
            <legend>مسیر {(index + 1).toLocaleString('fa-IR')}</legend>
            <div className="continuation-fields">
              <label className="field">
                منظور مشتری
                <textarea
                  required
                  rows={2}
                  maxLength={1000}
                  dir="auto"
                  value={option.meaning}
                  placeholder="مثلاً مشتری می‌خواهد در کلاس آنلاین شرکت کند."
                  onChange={(event) => updateOption(option.key, { meaning: event.target.value })}
                />
              </label>
              <div>
                <label className="field">
                  پاسخ تأییدشده
                  <select
                    required
                    value={option.targetId}
                    onChange={(event) => updateOption(option.key, { targetId: event.target.value })}
                  >
                    <option value="">انتخاب پاسخ</option>
                    {option.targetId && !selected && (
                      <option value={option.targetId}>
                        {targets.isSuccess ? 'پاسخ ذخیره‌شده در دسترس نیست' : 'پاسخ ذخیره‌شده'}
                      </option>
                    )}
                    {activeAnswers.map((answer) => (
                      <option key={answer.id} value={answer.id}>
                        {answer.name}
                      </option>
                    ))}
                  </select>
                </label>
                {selected?.content && (
                  <details className="continuation-preview">
                    <summary>مشاهده متن پاسخ</summary>
                    <p className="pre-wrap" dir="auto">
                      {selected.content}
                    </p>
                  </details>
                )}
              </div>
            </div>
            <Button
              type="button"
              onClick={() =>
                onChange({
                  ...value,
                  options: value.options.filter((path) => path.key !== option.key),
                })
              }
            >
              حذف مسیر
            </Button>
          </fieldset>
        );
      })}
      <div className="continuation-actions">
        <Button
          type="button"
          disabled={value.options.length >= 50}
          onClick={() =>
            onChange({
              ...value,
              options: [
                ...value.options,
                {
                  key: Math.max(-1, ...value.options.map((option) => option.key)) + 1,
                  meaning: '',
                  targetId: '',
                },
              ],
            })
          }
        >
          افزودن مسیر
        </Button>
        {value.options.length > 0 && targets.isSuccess && !activeAnswers.length && (
          <small className="muted">ابتدا یک پاسخ مستقیم فعال برای مقصد ثبت کنید.</small>
        )}
      </div>
      {value.options.length > 0 && (
        <div className="continuation-fallbacks">
          <p id={fallbackNoteId} className="muted">
            اگر فیلدی خالی باشد، در همان حالت پاسخ فعلی مشتری به روال عادی پشتیبانی هوش مصنوعی
            برمی‌گردد.
          </p>
          <div className="continuation-fields">
            <label className="field">
              پیام برای پاسخ مبهم یا چندمنظوره (اختیاری)
              <textarea
                aria-describedby={fallbackNoteId}
                rows={3}
                maxLength={4096}
                dir="auto"
                value={value.clarification ?? ''}
                onChange={(event) => onChange({ ...value, clarification: event.target.value })}
              />
            </label>
            <label className="field">
              پیام برای پاسخ نامرتبط یا خطای تشخیص (اختیاری)
              <textarea
                aria-describedby={fallbackNoteId}
                rows={3}
                maxLength={4096}
                dir="auto"
                value={value.recovery ?? ''}
                onChange={(event) => onChange({ ...value, recovery: event.target.value })}
              />
            </label>
          </div>
        </div>
      )}
    </fieldset>
  );
}
