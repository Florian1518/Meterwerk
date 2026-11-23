import { RESEND_ENDPOINT } from "./oncall-resend-config.mjs";
import { RESEND_TRANSPORT_TIMEOUT_MS } from "./oncall-timeouts.mjs";

// No SDK retries; no redirects; no provider response bodies or errors in logs.
// Only validated UUIDs and numeric HTTP status codes cross into evidence.
export async function sendResend({
  config,
  mail,
  beforeRequest,
  signal,
  timeoutMs = RESEND_TRANSPORT_TIMEOUT_MS,
  request = globalThis.fetch,
}) {
  let submitted = false,
    timer,
    status = null;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const result = (
    transport_result,
    ambiguity_state = "NONE",
    provider_message_id = null,
  ) => ({
    transport_result,
    api_result: transport_result,
    ambiguity_state,
    http_status: status,
    provider_message_id,
  });
  signal?.addEventListener("abort", abort, { once: true });
  let rejectAbort;
  const aborted = new Promise((_, reject) => {
    rejectAbort = reject;
  });
  // A synchronous gate can revoke the signal before Promise.race is attached.
  // Keep that early rejection handled; the race still observes the original promise.
  aborted.catch(() => {});
  const onAbort = () => rejectAbort(new Error("ABORTED"));
  controller.signal.addEventListener("abort", onAbort, { once: true });
  timer = setTimeout(abort, timeoutMs);
  try {
    if (signal?.aborted) return result("GATE_REVOKED");
    // Re-read the locked RunStore and send switch immediately before the request.
    try {
      beforeRequest();
    } catch {
      return result("GATE_REVOKED");
    }
    if (controller.signal.aborted) return result("GATE_REVOKED");
    const operation = async () => {
      submitted = true;
      const response = await request(RESEND_ENDPOINT, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": mail.idempotencyKey,
        },
        body: JSON.stringify({
          from: config.from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.body,
          headers: {
            "X-Meterwerk-Drill": mail.drillId,
            "X-Meterwerk-Correlation": mail.correlationKey,
          },
        }),
      });
      if (controller.signal.aborted) throw new Error("ABORTED");
      status =
        Number.isInteger(response.status) &&
        response.status >= 100 &&
        response.status <= 599
          ? response.status
          : null;
      if (status !== 200 && status !== 201) {
        await response.body?.cancel();
        if (status === 401 || status === 403) return result("AUTH_FAILED");
        if (status === 429) return result("RATE_LIMITED");
        if ([400, 404, 405, 413, 422].includes(status))
          return result("API_REJECTED");
        return result(
          status >= 500 ? "API_SERVER_ERROR" : "AMBIGUOUS",
          "OPERATOR_REVIEW_REQUIRED",
        );
      }
      const reader = response.body?.getReader();
      if (!reader) return result("AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED");
      const chunks = [];
      let size = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
          await reader.cancel();
          return result("AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED");
        }
        chunks.push(Buffer.from(value));
      }
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (
        typeof data?.id !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
          data.id,
        )
      )
        return result("AMBIGUOUS", "OPERATOR_REVIEW_REQUIRED");
      return result("RESEND_ACCEPTED", "NONE", data.id);
    };
    return await Promise.race([operation(), aborted]);
  } catch {
    return result(
      controller.signal.aborted ? "TIMEOUT" : "CONNECTION_FAILED",
      submitted ? "OPERATOR_REVIEW_REQUIRED" : "NONE",
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", onAbort);
    controller.abort();
  }
}
