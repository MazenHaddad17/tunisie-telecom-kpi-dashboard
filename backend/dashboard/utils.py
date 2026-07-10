import random
import string
from django.core.mail import EmailMultiAlternatives
from django.conf import settings


def generate_secure_password(length=12):
    """
    Generate a secure random password with a mix of characters.

    Args:
        length (int): Length of the password (default: 12)

    Returns:
        str: Generated password
    """
    lowercase = string.ascii_lowercase
    uppercase = string.ascii_uppercase
    digits = string.digits
    special = "!@#$%^&*()_+-=[]{}|;:,.<>?"

    password_chars = [
        random.choice(lowercase),
        random.choice(uppercase),
        random.choice(digits),
        random.choice(special),
    ]

    all_chars = lowercase + uppercase + digits + special
    for _ in range(length - 4):
        password_chars.append(random.choice(all_chars))

    random.shuffle(password_chars)
    return ''.join(password_chars)


def send_welcome_email(first_name: str, last_name: str, email: str, generated_password: str):
    """
    Send a HTML + text welcome email with user credentials.
    """
    login_url = 'http://localhost:5173/app'
    subject = 'Your Tunisie Telecom KPI Dashboard Account is Ready'
    from_email = f"Tunisie Telecom <{settings.EMAIL_HOST_USER}>"

    text_content = f"""Hello {first_name} {last_name},\n\n"""
    text_content += "Your account has been created for the KPI Dashboard.\n\n"
    text_content += f"Email: {email}\n"
    text_content += f"Password: {generated_password}\n\n"
    text_content += "Please log in using the URL below and change your password as soon as possible:\n"
    text_content += f"{login_url}\n\n"
    text_content += "Best regards,\nTunisie Telecom KPI Dashboard Team"

    html_content = f"""
<html>
  <body style=\"font-family: Arial, sans-serif; background-color:#f6f8fb; color:#333; margin:0; padding:0;\">
    <table width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:600px; margin:20px auto; background:#ffffff; border-radius:8px; overflow:hidden;\">
      <tr style=\"background:#002e5b; color:#fff;\">
        <td style=\"padding:20px; text-align:center;\">
          <h1 style=\"margin:0; font-size:24px;\">Tunisie Telecom KPI Dashboard</h1>
        </td>
      </tr>
      <tr>
        <td style=\"padding:24px;\">
          <p style=\"font-size:16px; margin:0 0 12px 0;\">
            Hello {first_name} {last_name},
          </p>
          <p style=\"margin:0 0 16px 0;\">
            Your account has been created successfully. Please log in with the following credentials:
          </p>
          <ul style=\"font-size:16px; margin:0 0 16px 20px;\">
            <li><strong>Email:</strong> {email}</li>
            <li><strong>Password:</strong> {generated_password}</li>
          </ul>

          <p style=\"font-size:14px; color:#666;\">
            Once you log in, please change your password immediately for security reasons.
          </p>
          <hr style=\"border:none; border-top:1px solid #e0e4e8; margin:24px 0;\">
          <p style=\"font-size:14px; color:#999;\">Thank you,<br>Tunisie Telecom</p>
        </td>
      </tr>
    </table>
  </body>
</html>
"""

    email_message = EmailMultiAlternatives(subject, text_content, from_email, [email])
    email_message.attach_alternative(html_content, "text/html")
    email_message.send(fail_silently=False)


def send_password_reset_email(first_name: str, last_name: str, email: str, new_password: str):
    """
    Send a HTML + text password reset email with new credentials.
    """
    login_url = 'http://localhost:5173'
    subject = 'Your Tunisie Telecom KPI Dashboard Password Reset'
    from_email = f"Tunisie Telecom <{settings.EMAIL_HOST_USER}>"

    text_content = f"""Hello {first_name} {last_name},\n\n"""
    text_content += "Your password has been reset as requested.\n\n"
    text_content += f"Email: {email}\n"
    text_content += f"New Password: {new_password}\n\n"
    text_content += "Please log in using the URL below:\n"
    text_content += f"{login_url}\n\n"
    text_content += "If you did not request this password reset, please contact support immediately.\n\n"
    text_content += "Best regards,\nTunisie Telecom KPI Dashboard Team"

    html_content = f"""
<html>
  <body style="font-family: Arial, sans-serif; background-color:#f6f8fb; color:#333; margin:0; padding:0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px; margin:20px auto; background:#ffffff; border-radius:8px; overflow:hidden;">
      <tr style="background:#002e5b; color:#fff;">
        <td style="padding:20px; text-align:center;">
          <h1 style="margin:0; font-size:24px;">Tunisie Telecom KPI Dashboard</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <p style="font-size:16px; margin:0 0 12px 0;">
            Hello {first_name} {last_name},
          </p>
          <p style="margin:0 0 16px 0;">
            Your password has been successfully reset. Use the following credentials to log in:
          </p>
          <ul style="font-size:16px; margin:0 0 16px 20px;">
            <li><strong>Email:</strong> {email}</li>
            <li><strong>New Password:</strong> {new_password}</li>
          </ul>



          <p style="font-size:14px; color:#666;">
            If you did not request this password reset, please contact our support team immediately.
          </p>
          <hr style="border:none; border-top:1px solid #e0e4e8; margin:24px 0;">
          <p style="font-size:14px; color:#999;">Thank you,<br>Tunisie Telecom</p>
        </td>
      </tr>
    </table>
  </body>
</html>
"""

    email_message = EmailMultiAlternatives(subject, text_content, from_email, [email])
    email_message.attach_alternative(html_content, "text/html")
    email_message.send(fail_silently=False)

