const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  host: process.env.MAILTRAP_HOST || "sandbox.smtp.mailtrap.io",
  port: Number(process.env.MAILTRAP_PORT || 2525),
  secure: false, // Use true for port 465, false for port 587
  auth: {
    user: process.env.MAILTRAP_USER || "d2adcf49427dfa",
    pass: process.env.MAILTRAP_PASS || "718d4e7cada188",
  },
});

module.exports = {
  sendMail: async (to, url) => {
    const info = await transporter.sendMail({
      from: "Admin@hahah.com",
      to: to,
      subject: "request resetpassword email",
      text: "click vao day de reset", // Plain-text version of the message
      html: "click vao <a href=" + url + ">day</a> de reset", // HTML version of the message
    });

    console.log("Message sent:", info.messageId);
  },
  sendUserWelcomePasswordMail: async (to, username, password) => {
    const info = await transporter.sendMail({
      from: process.env.MAIL_FROM || "Admin@hahah.com",
      to: to,
      subject: "Tai khoan moi cua ban",
      text: `Xin chao ${username}, mat khau dang nhap cua ban la: ${password}`,
      html: `<p>Xin chao <b>${username}</b>,</p><p>Mat khau dang nhap cua ban la: <b>${password}</b></p><p>Vui long doi mat khau ngay sau khi dang nhap.</p>`,
    });

    console.log("Message sent:", info.messageId);
  },
};
