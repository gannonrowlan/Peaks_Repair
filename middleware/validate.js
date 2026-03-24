function requirePositiveIntParam(paramName) {
  return (req, res, next) => {
    const value = Number(req.params?.[paramName]);
    if (!Number.isInteger(value) || value <= 0) {
      return res.status(400).send(`Invalid ${paramName}`);
    }
    return next();
  };
}

module.exports = { requirePositiveIntParam };