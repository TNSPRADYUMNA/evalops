# Real dataset provenance

This unmodified `winequality-red.csv` was downloaded from Kaggle **Red Wine Quality**, `uciml/red-wine-quality-cortez-et-al-2009`, version 2.

Kaggle source: https://www.kaggle.com/datasets/uciml/red-wine-quality-cortez-et-al-2009

Original authors: P. Cortez, A. Cerdeira, F. Almeida, T. Matos and J. Reis. Original dataset: https://archive.ics.uci.edu/dataset/186/wine+quality

Citation: Cortez et al., *Modeling wine preferences by data mining from physicochemical properties*, Decision Support Systems, 2009, DOI: 10.1016/j.dss.2009.05.016.

The Kaggle mirror lists **Open Database License / Database Contents License**. Retain this notice and comply with the database license when redistributing the data. License texts: https://opendatacommons.org/licenses/odbl/1-0/ and https://opendatacommons.org/licenses/dbcl/1-0/ . The software's MIT license does not replace the dataset license. The original UCI page separately provides its current licensing terms.

The CSV contains 1,599 real observations, 11 physicochemical features and an expert quality score. EvalOps derives a binary target (`quality >= 6`) for a bounded classification benchmark. It excludes contradictory feature groups and deduplicates feature-identical rows before splitting. The original CSV is preserved; transformations and exact row partitions are recorded in each evaluation snapshot.

These measurements demonstrate an evaluation system, not a guarantee of wine quality or performance on other datasets.
