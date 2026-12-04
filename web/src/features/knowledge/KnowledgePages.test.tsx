// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DraftEditorPage, KnowledgePage, ExactAnswerDetailPage } from './KnowledgePages';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const mockRequest = vi.fn();
vi.mock('../../core/api', () => ({
  request: (...args: unknown[]) => mockRequest(...args) as Promise<unknown>,
  jsonBody: (val: unknown) => JSON.stringify(val),
}));

const mockToast = vi.fn();
vi.mock('../../app/ToastProvider', () => ({
  useToast: () => mockToast,
}));

vi.mock('../../app/ConfirmationProvider', () => ({
  useConfirmation: () => vi.fn().mockResolvedValue(true),
}));

vi.mock('../../app/SessionProvider', () => ({
  useSession: () => ({
    businessPath: (path: string) => `/api/v1/businesses/business-1${path}`,
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('KnowledgePage "تعریف محتوای جدید" button', () => {
  it('navigates directly to /knowledge/new when clicked', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    mockRequest.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/knowledge') && (!init || init.method === 'GET' || !init.method)) {
        return Promise.resolve({
          published: [],
          drafts: [],
          exactAnswers: [],
        });
      }
      return Promise.reject(new Error(`Unhandled request to ${url}`));
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <KnowledgePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const buttons = await screen.findAllByRole('button', { name: /تعریف محتوای جدید/i });
    expect(buttons[0]).toBeInTheDocument();

    await userEvent.click(buttons[0]);

    expect(mockNavigate).toHaveBeenCalledWith('/knowledge/new');
  });

  it('navigates to /knowledge/new?type=exact when exact tab is active and clicked', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    mockRequest.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/knowledge') && (!init || init.method === 'GET' || !init.method)) {
        return Promise.resolve({
          published: [],
          drafts: [],
          exactAnswers: [],
        });
      }
      return Promise.reject(new Error(`Unhandled request to ${url}`));
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <KnowledgePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const exactTab = await screen.findByRole('button', { name: /پاسخ‌های کپی‌پیست FAQ/i });
    await userEvent.click(exactTab);

    const buttons = await screen.findAllByRole('button', { name: /تعریف محتوای جدید/i });
    await userEvent.click(buttons[0]);

    expect(mockNavigate).toHaveBeenCalledWith('/knowledge/new?type=exact');
  });
});

describe('DraftEditorPage at /knowledge/new', () => {
  it('renders creation form immediately without fetching draft details', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/knowledge/new']}>
          <Routes>
            <Route path="/knowledge/new" element={<DraftEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('تعریف محتوای جدید')).toBeInTheDocument();
    expect(screen.getByText(/📘 پایگاه دانش \(RAG\)/i)).toBeInTheDocument();
    expect(screen.getByText(/⚡ پاسخ مستقیم و کپی‌پیست \(FAQ\)/i)).toBeInTheDocument();
    expect(mockRequest).not.toHaveBeenCalledWith(
      expect.stringContaining('/knowledge/drafts/new'),
      expect.anything(),
    );
  });

  it('allows switching to Exact Answer mode and submitting a verbatim FAQ', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    mockRequest.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/exact-answers') && init?.method === 'POST') {
        return Promise.resolve({
          id: 'exact-123',
          name: 'شماره حساب',
          content: 'شماره کارت ما ۶۰۳۷۹۹',
          questions: [{ id: 'q-1', questionText: 'شماره کارت بدید' }],
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
      return Promise.reject(new Error(`Unhandled request to ${url}`));
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/knowledge/new']}>
          <Routes>
            <Route path="/knowledge/new" element={<DraftEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const exactCard = await screen.findByText(/⚡ پاسخ مستقیم و کپی‌پیست \(FAQ\)/i);
    await userEvent.click(exactCard);

    const titleInput = screen.getByPlaceholderText(/شماره شبا و کارت فروشگاه/i);
    const questionsTextarea = screen.getByPlaceholderText(/شماره حساب برای واریز چیه/i);
    const contentTextarea = screen.getByPlaceholderText(/متن پیام اول/i);

    await userEvent.type(titleInput, 'شماره حساب');
    await userEvent.type(questionsTextarea, 'شماره کارت بدید');
    await userEvent.type(contentTextarea, 'شماره کارت ما ۶۰۳۷۹۹');

    const submitBtn = screen.getByRole('button', { name: /ذخیره پاسخ کپی‌پیست/i });
    await userEvent.click(submitBtn);

    expect(mockRequest).toHaveBeenCalledWith(
      '/api/v1/businesses/business-1/exact-answers',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: 'شماره حساب',
          messages: ['شماره کارت ما ۶۰۳۷۹۹'],
          questions: ['شماره کارت بدید'],
          isActive: true,
        }),
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/knowledge/exact-answers/exact-123', {
      replace: true,
    });
  });

  it('allows saving a knowledge draft when isNew', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    mockRequest.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/knowledge/drafts') && init?.method === 'POST') {
        return Promise.resolve({
          id: 'created-draft-999',
          title: '',
          description: '',
          revision: 1,
        });
      }
      if (url.includes('/knowledge/drafts/created-draft-999') && init?.method === 'PATCH') {
        return Promise.resolve({
          id: 'created-draft-999',
          title: 'شرایط گارانتی',
          description: 'گارانتی به مدت ۶ ماه معتبر است.',
          revision: 2,
        });
      }
      return Promise.reject(new Error(`Unhandled request to ${url}`));
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/knowledge/new']}>
          <Routes>
            <Route path="/knowledge/new" element={<DraftEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const titleInput = screen.getByPlaceholderText(/شرایط بازگشت وجه/i);
    const descTextarea = screen.getByPlaceholderText(/اطلاعات دقیق و قابل استناد/i);

    await userEvent.type(titleInput, 'شرایط گارانتی');
    await userEvent.type(descTextarea, 'گارانتی به مدت ۶ ماه معتبر است.');

    const saveBtn = screen.getByRole('button', { name: /ذخیره پیش‌نویس/i });
    await userEvent.click(saveBtn);

    expect(mockRequest).toHaveBeenCalledWith(
      '/api/v1/businesses/business-1/knowledge/drafts',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/v1/businesses/business-1/knowledge/drafts/created-draft-999',
      expect.objectContaining({ method: 'PATCH' }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/knowledge/drafts/created-draft-999', {
      replace: true,
    });
  });
});

const approvedTarget = {
  id: 'next',
  name: 'کلاس‌های پیشرفته',
  content: 'برای کلاس پیشرفته ثبت‌نام کنید.',
  isActive: true,
};

it.each([
  ['', ''],
  ['  یک مورد رو مشخص کن.  ', ''],
  ['', 'دوباره بفرمایید.'],
  ['   ', ''],
])(
  'creates an FAQ with path settings and optional fallback values (%j, %j)',
  async (clarification, recovery) => {
    const path = '/api/v1/businesses/business-1/exact-answers';
    mockRequest.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/knowledge')) return Promise.resolve({ exactAnswers: [approvedTarget] });
      if (url === path && init?.method === 'POST') return Promise.resolve({ id: 'created' });
      throw new Error('Unexpected request');
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/knowledge/new?type=exact']}>
          <Routes>
            <Route path="/knowledge/new" element={<DraftEditorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(/شماره شبا و کارت فروشگاه/i), 'سابقه');
    await user.type(screen.getByPlaceholderText(/متن پیام اول/i), 'قبلاً شرکت کردید؟');
    await user.click(screen.getByRole('button', { name: 'افزودن مسیر' }));
    await user.type(screen.getByLabelText('منظور مشتری'), 'سابقه شرکت دارد');
    await screen.findByRole('option', { name: approvedTarget.name });
    await user.selectOptions(screen.getByLabelText('پاسخ تأییدشده'), approvedTarget.id);
    if (clarification) await user.type(screen.getByLabelText(/پیام برای پاسخ مبهم/), clarification);
    if (recovery) await user.type(screen.getByLabelText(/پیام برای پاسخ نامرتبط/), recovery);
    await user.click(screen.getByRole('button', { name: 'ذخیره پاسخ کپی‌پیست' }));

    expect(mockRequest).toHaveBeenCalledWith(
      path,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: 'سابقه',
          messages: ['قبلاً شرکت کردید؟'],
          questions: [],
          isActive: true,
          continuations: {
            clarification,
            recovery,
            options: [{ meaning: 'سابقه شرکت دارد', targetId: approvedTarget.id }],
          },
        }),
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/knowledge/exact-answers/created', {
      replace: true,
    });
  },
);

it('edits continuation settings with the main save, keeps input after failure, and removes paths', async () => {
  const parent = {
    id: 'parent',
    name: 'سابقه',
    content: 'قبلاً شرکت کردید؟',
    questions: [],
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    continuations: {
      options: [{ meaning: 'سابقه شرکت در کلاس دارد', targetId: approvedTarget.id }],
      clarification: 'یک مورد رو مشخص کن.',
    } as unknown,
  };
  const path = '/api/v1/businesses/business-1/exact-answers/parent';
  let fail = true;
  mockRequest.mockImplementation((url: string, init?: RequestInit) => {
    if (url.endsWith('/knowledge')) return Promise.resolve({ exactAnswers: [approvedTarget] });
    if (url === path && init?.method === 'PATCH') {
      if (fail) {
        fail = false;
        return Promise.reject(new Error('ذخیره انجام نشد. دوباره تلاش کنید.'));
      }
      Object.assign(parent, JSON.parse(typeof init.body === 'string' ? init.body : ''));
      return Promise.resolve({ ...parent });
    }
    if (url === path) return Promise.resolve({ ...parent });
    throw new Error('Unexpected request');
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/knowledge/exact-answers/parent']}>
        <Routes>
          <Route path="/knowledge/exact-answers/:id" element={<ExactAnswerDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const edit = await screen.findByRole('button', { name: 'ویرایش پاسخ' });
  expect(screen.queryByText('ادامه گفتگو')).not.toBeInTheDocument();
  await user.click(edit);
  await user.click(screen.getByRole('button', { name: 'افزودن پیام' }));
  await user.type(screen.getByLabelText('پیام ۲'), '  ***\nخط دوم  ');
  await user.click(screen.getAllByRole('button', { name: 'بالا' })[1]);
  await user.click(screen.getByRole('button', { name: 'افزودن پیام' }));
  await user.click(screen.getAllByRole('button', { name: 'حذف پیام' })[2]);
  const meaning = screen.getByLabelText('منظور مشتری');
  const clarification = screen.getByLabelText(/پیام برای پاسخ مبهم/);
  const recovery = screen.getByLabelText(/پیام برای پاسخ نامرتبط/);
  expect(clarification).toHaveValue('یک مورد رو مشخص کن.');
  expect(recovery).toHaveValue('');
  await user.clear(clarification);
  await user.clear(meaning);
  await user.type(meaning, 'قبلاً ثبت‌نام کرده است');
  await user.click(screen.getByRole('button', { name: 'ذخیره تغییرات' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ذخیره انجام نشد.');
  expect(clarification).toHaveValue('');
  expect(meaning).toHaveValue('قبلاً ثبت‌نام کرده است');

  await user.click(screen.getByRole('button', { name: 'ذخیره تغییرات' }));
  await screen.findByRole('button', { name: 'ویرایش پاسخ' });
  expect(parent.continuations).toEqual({
    options: [{ meaning: 'قبلاً ثبت‌نام کرده است', targetId: approvedTarget.id }],
    clarification: '',
    recovery: '',
  });
  await user.click(screen.getByRole('button', { name: 'ویرایش پاسخ' }));
  expect(screen.getByLabelText('پیام ۱')).toHaveValue('  ***\nخط دوم  ');
  expect(screen.getByLabelText('پیام ۲')).toHaveValue(parent.content);
  await user.click(screen.getByRole('button', { name: 'حذف مسیر' }));
  await user.click(screen.getByRole('button', { name: 'ذخیره تغییرات' }));
  await screen.findByRole('button', { name: 'ویرایش پاسخ' });
  expect(parent.continuations).toBeNull();
});
