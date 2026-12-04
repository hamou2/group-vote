import React, { useEffect, useState } from 'react';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';
import ParticipantAvatar from '@/components/ParticipantAvatar';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { api } from '@/lib/api';
import { groupLabel } from '@/lib/groups';
import { formatDate } from '@/lib/format';

export default function AdminTrash() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const load = async () => {
    const data = await api.adminData('trash', {});
    setRows((data && data.participants) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const restore = async (row) => {
    setBusyId(row.id);
    setError('');
    const data = await api.adminData('restoreParticipant', { participant_id: row.id });
    setBusyId('');
    if (data && data.restored) {
      setRows((prev) => prev.filter((item) => item.id !== row.id));
    } else {
      setError((data && data.error) || 'تعذّر استرجاع الحساب، جرّب تاني.');
    }
  };

  const permanentlyDelete = async () => {
    const row = deleteTarget;
    setDeleteTarget(null);
    if (!row) return;
    setBusyId(row.id);
    setError('');
    // Keep the action name aligned with the Cloudflare admin-data endpoint.
    const data = await api.adminData('permanentDeleteParticipant', { participant_id: row.id });
    setBusyId('');
    if (data && data.permanently_deleted) {
      setRows((prev) => prev.filter((item) => item.id !== row.id));
    } else {
      setError((data && data.error) || 'تعذّر حذف الحساب نهائيًا، جرّب تاني.');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-3xl border border-border bg-card p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-xs font-semibold">بنحمّل سلة المحذوفات…</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-heading text-base font-extrabold text-primary">
          <Trash2 className="h-4 w-4 text-accent" />
          سلة المحذوفات
        </h2>
        <span className="rounded-full bg-secondary px-2.5 py-1 text-[10px] font-bold text-secondary-foreground">
          {rows.length}
        </span>
      </div>

      <p className="rounded-2xl bg-secondary/70 px-3 py-2 text-[11px] leading-relaxed font-semibold text-secondary-foreground">
        أي حساب بتحذفه بيتنقل هنا لمدة 30 يوم وتقدر ترجعه في أي وقت بالبيانات والحجوزات. بعد المدة
        بيتحذف نهائيًا لوحده، أو تقدر تحذفه نهائيًا فورًا.
      </p>

      {error ? (
        <p className="rounded-xl bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
          {error}
        </p>
      ) : null}

      {!rows.length ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-xs text-muted-foreground">السلة فاضية — مفيش حسابات محذوفة.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-card"
            >
              <ParticipantAvatar
                size="md"
                name={row.full_name}
                gender={row.gender}
                photoUrl={row.photo_url}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-primary">{row.full_name}</p>
                <p className="text-[10px] text-muted-foreground">
                  {groupLabel(row.group)} · اتحذف في {formatDate(row.deleted_at)} · فاضل{' '}
                  {row.days_left} يوم
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full border-accent/40 text-accent hover:bg-accent/10 hover:text-accent"
                disabled={busyId === row.id}
                onClick={() => restore(row)}
              >
                {busyId === row.id ? (
                  <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="me-1.5 h-3.5 w-3.5" />
                )}
                استرجاع
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="rounded-full"
                disabled={busyId === row.id}
                onClick={() => setDeleteTarget(row)}
              >
                {busyId === row.id ? (
                  <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="me-1.5 h-3.5 w-3.5" />
                )}
                حذف نهائي
              </Button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => (open ? null : setDeleteTarget(null))}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>حذف الحساب نهائيًا؟</AlertDialogTitle>
            <AlertDialogDescription>
              الحساب «{deleteTarget ? deleteTarget.full_name : ''}» وكل جلساته وحجوزاته هيتحذفوا نهائيًا، ومش هتقدر تسترجعه بعد كده.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={permanentlyDelete}>
              حذف نهائي
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}