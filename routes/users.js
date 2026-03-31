var express = require("express");
var router = express.Router();
let {
  CreateUserValidator,
  validationResult,
} = require("../utils/validatorHandler");
let userModel = require("../schemas/users");
let userController = require("../controllers/users");
let { CheckLogin, CheckRole } = require("../utils/authHandler");
let { uploadExcel } = require("../utils/uploadHandler");
let exceljs = require("exceljs");
let path = require("path");
let fs = require("fs");
let roleModel = require("../schemas/roles");
let { sendUserWelcomePasswordMail } = require("../utils/mailHandler");
let crypto = require("crypto");

function generatePassword(length = 16) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let password = "";
  for (let i = 0; i < length; i++) {
    const index = crypto.randomInt(0, chars.length);
    password += chars[index];
  }
  return password;
}

router.get(
  "/",
  CheckLogin,
  CheckRole("ADMIN", "MODERATOR"),
  async function (req, res, next) {
    let users = await userModel.find({ isDeleted: false }).populate({
      path: "role",
      select: "name",
    });
    res.send(users);
  },
);

router.get(
  "/:id",
  CheckLogin,
  CheckRole("ADMIN"),
  async function (req, res, next) {
    try {
      let result = await userModel.find({
        _id: req.params.id,
        isDeleted: false,
      });
      if (result.length > 0) {
        res.send(result);
      } else {
        res.status(404).send({ message: "id not found" });
      }
    } catch (error) {
      res.status(404).send({ message: "id not found" });
    }
  },
);

router.post(
  "/",
  CreateUserValidator,
  validationResult,
  async function (req, res, next) {
    try {
      let newItem = await userController.CreateAnUser(
        req.body.username,
        req.body.password,
        req.body.email,
        req.body.role,
      );
      res.send(newItem);
    } catch (err) {
      res.status(400).send({ message: err.message });
    }
  },
);

router.post(
  "/import-excel",
  uploadExcel.any(),
  async function (req, res, next) {
    if (!req.file && Array.isArray(req.files) && req.files.length > 0) {
      req.file = req.files[0];
    }

    if (!req.file) {
      return res.status(400).send({ message: "file khong duoc rong" });
    }

    const filePath = path.join(__dirname, "../uploads", req.file.filename);
    const rows = [];

    try {
      const userRole = await roleModel.findOne({
        isDeleted: false,
        name: { $regex: /^user$/i },
      });

      if (!userRole) {
        return res.status(400).send({ message: "khong tim thay role user" });
      }

      const workBook = new exceljs.Workbook();
      await workBook.xlsx.readFile(filePath);
      const worksheet = workBook.worksheets[0];
      const total = Math.max(worksheet.rowCount - 1, 0);
      const summary = {
        total,
        created: 0,
        resent: 0,
        emailed: 0,
        skipped: 0,
      };

      const existingUsers = await userModel.find({ isDeleted: false });
      const usernameMap = new Map();
      const emailMap = new Map();
      for (const user of existingUsers) {
        usernameMap.set(user.username, user);
        emailMap.set(user.email, user);
      }

      for (let index = 2; index <= worksheet.rowCount; index++) {
        const row = worksheet.getRow(index);
        const username = String(row.getCell(1).value || "").trim();
        const email = String(row.getCell(2).value || "")
          .trim()
          .toLowerCase();
        const errors = [];

        if (!username) {
          errors.push("username khong duoc de trong");
        }
        if (!email) {
          errors.push("email khong duoc de trong");
        }

        if (errors.length > 0) {
          summary.skipped += 1;
          rows.push({
            row: index,
            status: "skipped",
            reasons: errors,
          });
          continue;
        }

        const plainPassword = generatePassword(16);
        const userByEmail = emailMap.get(email);
        const userByUsername = usernameMap.get(username);

        if (userByUsername && !userByEmail) {
          summary.skipped += 1;
          rows.push({
            row: index,
            status: "skipped",
            reasons: ["username da ton tai voi email khac"],
          });
          continue;
        }

        if (
          userByEmail &&
          userByUsername &&
          String(userByEmail._id) !== String(userByUsername._id)
        ) {
          summary.skipped += 1;
          rows.push({
            row: index,
            status: "skipped",
            reasons: ["xung dot username va email voi 2 tai khoan khac nhau"],
          });
          continue;
        }

        if (userByEmail) {
          userByEmail.password = plainPassword;
          await userByEmail.save();
          summary.resent += 1;

          let resendMailError = null;
          try {
            await sendUserWelcomePasswordMail(
              userByEmail.email,
              userByEmail.username,
              plainPassword,
            );
            summary.emailed += 1;
          } catch (error) {
            resendMailError = error.message;
          }

          rows.push({
            row: index,
            status: resendMailError ? "resent_email_failed" : "resent_emailed",
            data: {
              _id: userByEmail._id,
              username: userByEmail.username,
              email: userByEmail.email,
              role: userRole.name,
            },
            reasons: resendMailError ? [resendMailError] : [],
          });
          continue;
        }

        try {
          const newUser = await userController.CreateAnUser(
            username,
            plainPassword,
            email,
            userRole._id,
          );
          summary.created += 1;

          let mailError = null;
          try {
            await sendUserWelcomePasswordMail(email, username, plainPassword);
            summary.emailed += 1;
          } catch (error) {
            mailError = error.message;
          }

          usernameMap.set(newUser.username, newUser);
          emailMap.set(newUser.email, newUser);

          rows.push({
            row: index,
            status: mailError ? "created_email_failed" : "created_emailed",
            data: {
              _id: newUser._id,
              username: newUser.username,
              email: newUser.email,
              role: userRole.name,
            },
            reasons: mailError ? [mailError] : [],
          });
        } catch (error) {
          summary.skipped += 1;
          rows.push({
            row: index,
            status: "skipped",
            reasons: [error.message],
          });
        }
      }

      res.send({
        summary,
        rows,
      });
    } catch (error) {
      res.status(400).send({ message: error.message });
    } finally {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  },
);

router.put("/:id", async function (req, res, next) {
  try {
    let id = req.params.id;
    let updatedItem = await userModel.findByIdAndUpdate(id, req.body, {
      new: true,
    });

    if (!updatedItem) return res.status(404).send({ message: "id not found" });

    let populated = await userModel.findById(updatedItem._id);
    res.send(populated);
  } catch (err) {
    res.status(400).send({ message: err.message });
  }
});

router.delete("/:id", async function (req, res, next) {
  try {
    let id = req.params.id;
    let updatedItem = await userModel.findByIdAndUpdate(
      id,
      { isDeleted: true },
      { new: true },
    );
    if (!updatedItem) {
      return res.status(404).send({ message: "id not found" });
    }
    res.send(updatedItem);
  } catch (err) {
    res.status(400).send({ message: err.message });
  }
});

module.exports = router;
