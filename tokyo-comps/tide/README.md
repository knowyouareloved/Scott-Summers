# The total, while the companies report

What can be said on each day of a year about the sales and profits of all our companies together, while their reports arrive. Exploratory: seven past years that
had been looked at before, and the year in progress. Method, results with the losses first, and limits: [`docs/TIDE.md`](../docs/TIDE.md).
The page that shows it: [When is the total known?](https://hiroyukisen.com/Scott-Summers/home/tide/)

| File | What it does |
|---|---|
| `config.py` | what the method fixed before the first table |
| `basket.py` | which companies a year's total counts, on which day each reports, what the simple rules say |
| `margins.py` | from 19 published quantiles to a whole distribution |
| `flow.py` | the four ways to add companies up, and the total on a day |
| `known.py` | the same code on invented markets whose answer is known |
| `standin.py` | what the 19 quantiles cost against the model's own 199 |
| `study.py`, `report.py` | the command and the tables |

```
python -m tide.study --check      # everything again from committed tables, about two minutes
python -m tide.known              # the invented markets
```
