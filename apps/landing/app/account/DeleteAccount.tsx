import { useState } from "react";
import { fetchDeletePreview, passwordRefused, postAccount, type DeletePreview } from "../../lib/account";
import type { Locale } from "../../lib/routes";
import { deleteAccountError } from "./copy";
import { DeleteAccountView, type DeleteAccountViewProps } from "./DeleteAccountView";

/**
 * Deleting the account, at the foot of the account page. Opening it asks the worker what the account has, so the
 * person reads what stays behind before they type the password. The worker decides everything: this sends the
 * password and whether the text of the requests goes too, and shows what it answered.
 */
export function DeleteAccount({ locale, onDeleted }: { locale: Locale; onDeleted: () => void }) {
  const [stage, setStage] = useState<DeleteAccountViewProps["stage"]>("closed");
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [password, setPassword] = useState("");
  const [withdrawText, setWithdrawText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setStage("loading");
    setError(null);
    const read = await fetchDeletePreview();
    setPreview(read);
    setStage(read ? "ready" : "unread");
  }

  function close() {
    setStage("closed");
    setPassword("");
    setWithdrawText(false);
    setError(null);
  }

  async function submit() {
    if (busy) return;
    if (!password) return setError(deleteAccountError(locale, "required"));
    setError(null);
    setBusy(true);
    const answer = await postAccount<{ deleted?: boolean }>("/delete-account", { password, withdrawText });
    setBusy(false);
    if (answer.ok && answer.data.deleted === true) return onDeleted();
    if (passwordRefused(answer)) setPassword("");
    setError(deleteAccountError(locale, answer.ok ? "generic" : answer.code, answer.ok ? 1 : answer.waitMinutes));
  }

  return (
    <DeleteAccountView
      locale={locale}
      stage={stage}
      preview={preview}
      password={password}
      withdrawText={withdrawText}
      busy={busy}
      error={error}
      onOpen={() => void open()}
      onClose={close}
      onRetry={() => void open()}
      onPassword={setPassword}
      onWithdraw={setWithdrawText}
      onSubmit={() => void submit()}
    />
  );
}
