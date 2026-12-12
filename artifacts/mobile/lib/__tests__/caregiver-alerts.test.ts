// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deliveryStatusLabel, linkStatusLabel, summarizeChannelStatus,
} from "../caregiverAlertStatus.ts";

test("per-channel status labels are honest", () => {
  assert.equal(deliveryStatusLabel("push", "sent"), "In-app push: sent");
  assert.match(deliveryStatusLabel("push", "no_app"), /no app yet/);
  assert.match(deliveryStatusLabel("email", "not_configured"), /not set up on server/);
  assert.equal(deliveryStatusLabel("sms", "failed"), "SMS: failed");
  assert.equal(linkStatusLabel("accepted"), "In-app alerts on");
  assert.equal(linkStatusLabel("pending"), "Invite pending");
});

test("channel summary counts only sent, per channel", () => {
  assert.equal(summarizeChannelStatus(undefined), "");
  assert.equal(summarizeChannelStatus([{ channelStatus: { push: "no_app", email: "failed" } }]), "");
  assert.equal(
    summarizeChannelStatus([
      { channelStatus: { push: "sent", email: "sent" } },
      { channelStatus: { push: "no_app", email: "sent", sms: "not_configured" } },
    ]),
    " (in-app push to 1, email to 2)",
  );
});
