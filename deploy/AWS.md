# Put FrostPrep on AWS

One EC2 server runs the app and its database. Caddy adds HTTPS. Allow about 45 minutes the first time.

## 1. Push the code first
The server downloads it from GitHub, so commit and push before you start.

## 2. AWS account
1. Sign up at https://aws.amazon.com/free.
2. In **Billing and Cost Management > Budgets**, create a small monthly cost budget with an email alert.
3. At the top right, pick the region **Asia Pacific (Mumbai)**.

## 3. Launch the server
Open **EC2 > Launch instance** and set:

| Field | Value |
|---|---|
| Name | interview-rescue |
| Image | Ubuntu Server 24.04 LTS |
| Instance type | t3.small or t3.micro (pick one marked free tier eligible) |
| Key pair | Proceed without a key pair |
| Network settings | Tick **Allow HTTPS** and **Allow HTTP** from the internet. Keep SSH allowed |
| Storage | 16 GB |

Click **Launch instance**.

## 3b. Let the server use Bedrock and Polly
1. Open **IAM > Roles > Create role**. Choose **AWS service**, then **EC2**.
2. Skip the permission list and create the role with the name `interview-rescue`.
3. Open the role, choose **Add permissions > Create inline policy > JSON**, paste this and save:

```
{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Action": ["bedrock:InvokeModel", "polly:SynthesizeSpeech"], "Resource": "*" }]
}
```

4. In **EC2**, select the instance, then **Actions > Security > Modify IAM role**, and pick `interview-rescue`.

## 4. Install the app
Select the instance, click **Connect > EC2 Instance Connect > Connect**. A terminal opens in the browser. Run:

```
curl -fsSL https://raw.githubusercontent.com/nidhiii128/interviewrescue/main/deploy/setup.sh | sudo bash
```

It takes a few minutes and ends with your app's `https://...sslip.io` address.

## 5. Add your keys
```
sudo nano /opt/interview-rescue/.env
```
Make sure it has the lines `USE_BEDROCK=1` and `AWS_REGION=ap-south-1`, then fill in `SMTP_USER` (your Gmail address) and `SMTP_PASS` (the Gmail app password).
Press Ctrl+O, Enter, Ctrl+X. Then:

```
sudo systemctl restart interview-rescue
```

Without the SMTP values nobody can sign up.

## 6. Check it
On your phone, open the address, create an account, enter the emailed code, upload a resume,
make a plan and tap **Use free**. Judges will do the same.

## If something fails
| Problem | Run or check |
|---|---|
| App not loading | `sudo systemctl status interview-rescue caddy` |
| See errors | `sudo journalctl -u interview-rescue -n 50` |
| No HTTPS certificate | `sudo journalctl -u caddy -n 50`, and check ports 80 and 443 are open |
| Update after a push | run the command from step 4 again |

The address changes if you **stop** the server (a reboot keeps it). If that happens, run step 4 again.

## After the hackathon
Terminate the instance if you no longer need it, so it stops using your credits.
