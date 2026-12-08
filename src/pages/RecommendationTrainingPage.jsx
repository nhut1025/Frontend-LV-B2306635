import { useEffect, useState } from 'react';
import { Loader2, Play, RefreshCw } from 'lucide-react';
import Layout from '../components/Layout';
import Alert from '../components/Alert';
import { getErrorMessage } from '../api/client';
import { recommendationTrainingApi } from '../api/recommendationTraining';

const STATUS_LABELS = {
  idle: 'Chưa chạy batch trong phiên máy chủ hiện tại.',
  running: 'Batch đang chạy.',
  succeeded: 'Batch đã hoàn tất thành công.',
  failed: 'Batch chạy thất bại.',
};

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

export default function RecommendationTrainingPage() {
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadStatus() {
    try {
      const response = await recommendationTrainingApi.getStatus();
      setJob(response.data.job);
      setError('');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  useEffect(() => {
    if (job?.status !== 'running') return undefined;
    const intervalId = window.setInterval(loadStatus, 3000);
    return () => window.clearInterval(intervalId);
  }, [job?.status]);

  async function handleRunNow() {
    setStarting(true);
    setError('');
    setNotice('');
    try {
      const response = await recommendationTrainingApi.runNow();
      setJob(response.data.job);
      setNotice('Đã bắt đầu chạy batch gợi ý.');
    } catch (requestError) {
      if (requestError.response?.data?.job) setJob(requestError.response.data.job);
      setError(getErrorMessage(requestError));
    } finally {
      setStarting(false);
    }
  }

  const isRunning = job?.status === 'running';

  return (
    <Layout>
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        <header>
          <p className="text-sm font-medium uppercase tracking-wide text-basil-700">Khu vực quản lý</p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-ink">Huấn luyện gợi ý món ăn</h1>
          <p className="mt-1 text-sm text-slate-500">
            Batch tự động chạy vào Chủ nhật lúc 02:00 theo giờ máy chủ. Có thể chạy lại thủ công khi cần.
          </p>
        </header>

        {error && <Alert type="error">{error}</Alert>}
        {notice && <Alert type="success">{notice}</Alert>}

        <section className="card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">Trạng thái batch gần nhất</h2>
              {loading ? (
                <p className="mt-2 flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 size={16} className="animate-spin" /> Đang tải trạng thái…
                </p>
              ) : (
                <>
                  <p className="mt-2 text-sm text-slate-600">
                    {STATUS_LABELS[job?.status] || 'Không xác định trạng thái.'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Bắt đầu: {formatDate(job?.startedAt)} · Hoàn tất: {formatDate(job?.completedAt)}
                    {job?.trigger ? ` · Nguồn: ${job.trigger === 'scheduled' ? 'tự động' : 'thủ công'}` : ''}
                  </p>
                  {job?.error && <p className="mt-2 text-sm text-clay-700">{job.error}</p>}
                </>
              )}
            </div>
            <button
              type="button"
              onClick={handleRunNow}
              disabled={starting || isRunning}
              className="btn-primary"
            >
              {starting || isRunning
                ? <Loader2 size={16} className="animate-spin" />
                : <Play size={16} />}
              {isRunning ? 'Batch đang chạy' : 'Chạy batch ngay'}
            </button>
          </div>
          <div className="flex items-start gap-2 border-t border-slate-100 pt-4 text-sm text-slate-500">
            <RefreshCw size={15} className="mt-0.5 shrink-0" />
            <p>
              Batch cập nhật mô hình popularity, content-based và item-KNN. Không thể khởi chạy batch khác
              khi một batch đang chạy.
            </p>
          </div>
        </section>
      </div>
    </Layout>
  );
}
