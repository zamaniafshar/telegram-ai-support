import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../app/SessionProvider';
import { useToast } from '../../app/ToastProvider';
import { Button, Card, QueryState } from '../../components/ui';
import { jsonBody, request } from '../../core/api';
import type { AnswerContinuations, ExactAnswerItem } from '../../core/types';

export function ContinuationEditor({ item }: { item: ExactAnswerItem }) {
  const { businessPath } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<AnswerContinuations | null>(null);
  const targets = useQuery({
    queryKey: ['knowledge', businessPath(''), ''],
    queryFn: () => request<{ exactAnswers: ExactAnswerItem[] }>(businessPath('/knowledge')),
    enabled: draft !== null,
  });
  const save = useMutation({
    mutationFn: (continuations: AnswerContinuations | null) =>
      request(businessPath(`/exact-answers/${item.id}/continuations`), {
        method: 'PUT',
        body: jsonBody({ continuations }),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({
        queryKey: ['exact-answer-detail', businessPath(''), item.id],
      });
      setDraft(null);
      toast('ادامه‌های گفتگو ذخیره شدند.');
    },
    onError: (error) => toast(error.message, 'error'),
  });

  if (!draft)
    return (
      <Card title="ادامه گفتگو">
        <p>
          {item.continuations
            ? `${item.continuations.options.length.toLocaleString('fa-IR')} مسیر برای پاسخ مشتری`
            : 'گفتگو با این پیام پایان می‌یابد.'}
        </p>
        <Button
          onClick={() =>
            setDraft(item.continuations ?? { options: [], clarification: '', recovery: '' })
          }
        >
          تنظیم ادامه گفتگو
        </Button>
      </Card>
    );

  const updateOption = (index: number, patch: Partial<AnswerContinuations['options'][number]>) =>
    setDraft({
      ...draft,
      options: draft.options.map((o, i) => (i === index ? { ...o, ...patch } : o)),
    });
  return (
    <Card title="ادامه گفتگو">
      <QueryState pending={targets.isPending} error={targets.error}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(draft.options.length ? draft : null);
          }}
        >
          <fieldset disabled={save.isPending}>
            <legend>مسیرهای پاسخ مشتری</legend>
            {draft.options.map((option, index) => (
              <div className="chunk" key={index}>
                <label className="field">
                  منظور مشتری
                  <textarea
                    required
                    maxLength={1000}
                    value={option.meaning}
                    placeholder="مثلاً مشتری می‌گوید قبلاً در کلاس شرکت کرده است."
                    onChange={(e) => updateOption(index, { meaning: e.target.value })}
                  />
                </label>
                <label className="field">
                  پیام بعدی
                  <select
                    required
                    value={option.targetId}
                    onChange={(e) => updateOption(index, { targetId: e.target.value })}
                  >
                    <option value="">انتخاب پاسخ تأییدشده</option>
                    {targets.data?.exactAnswers
                      .filter((a) => a.isActive)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </label>
                <Button
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, options: draft.options.filter((_, i) => i !== index) })
                  }
                >
                  حذف مسیر
                </Button>
              </div>
            ))}
            <Button
              type="button"
              disabled={draft.options.length >= 50}
              onClick={() =>
                setDraft({ ...draft, options: [...draft.options, { meaning: '', targetId: '' }] })
              }
            >
              افزودن مسیر
            </Button>
            {draft.options.length > 0 && (
              <>
                <label className="field">
                  پیام برای پاسخ مبهم یا چندمنظوره
                  <textarea
                    required
                    maxLength={4096}
                    value={draft.clarification}
                    onChange={(e) => setDraft({ ...draft, clarification: e.target.value })}
                  />
                </label>
                <label className="field">
                  پیام برای پاسخ نامرتبط یا خطای تشخیص
                  <textarea
                    required
                    maxLength={4096}
                    value={draft.recovery}
                    onChange={(e) => setDraft({ ...draft, recovery: e.target.value })}
                  />
                </label>
              </>
            )}
            <div className="button-row">
              <Button type="submit" variant="primary">
                ذخیره مسیرها
              </Button>
              <Button type="button" onClick={() => setDraft(null)}>
                انصراف
              </Button>
            </div>
          </fieldset>
        </form>
      </QueryState>
    </Card>
  );
}
