<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ $clinicName }} — Dental Reminder</title>
</head>
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <tr>
            <td style="padding:20px 24px;background-color:#0f172a;color:#ffffff;">
                <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#94a3b8;">NgitiTap Patient Reminder</div>
                <div style="font-size:18px;font-weight:700;margin-top:4px;">{{ $clinicName }}</div>
            </td>
        </tr>
        <tr>
            <td style="padding:24px;">
                <p style="margin:0 0 12px 0;font-size:15px;line-height:1.5;">
                    Hello <strong>{{ $patientName }}</strong>,
                </p>
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">
                    {{ $reminderMessage }}
                </p>

                @if ($appointmentStartFormatted)
                    <div style="margin:16px 0;padding:12px 16px;background-color:#f0fdfa;border:1px solid #99f6e4;border-radius:8px;font-size:14px;color:#115e59;">
                        <strong>Scheduled Appointment:</strong> {{ $appointmentStartFormatted }}
                    </div>
                @endif

                <p style="margin:16px 0 0 0;font-size:12px;color:#64748b;">
                    Reminder type: {{ str_replace('_', ' ', $reminderType) }}
                    @if ($scheduledForFormatted)
                        · Scheduled for {{ $scheduledForFormatted }}
                    @endif
                </p>
            </td>
        </tr>
        <tr>
            <td style="padding:16px 24px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
                Sent on behalf of {{ $clinicName }} via NgitiTap Dental Practice Management.
            </td>
        </tr>
    </table>
</body>
</html>
